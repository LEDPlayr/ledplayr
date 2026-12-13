import type { AudioEnvelope } from "#lib/audioEnvelope.js";
import type { Color, Scene } from "#lib/client/index.js";
import type { DisplayNode, LayoutIndex, ResolvedMember } from "#lib/layout.js";
import type { Light } from "#lib/lightEffects.js";
import type { LyricsTrack } from "#lib/lipSync.js";
import type { UV } from "#lib/projection.js";
import type {
  BlendMode,
  Clip,
  EffectClipEffect,
  Layer,
  SequenceProject,
} from "#lib/sequenceProject.js";

import { findEffect } from "#lib/effects.js";
import { importedColors } from "#lib/importedFrames.js";
import { resolveGroup, resolveMember } from "#lib/layout.js";
import { projectNodes } from "#lib/projection.js";
import { hashString } from "#lib/rng.js";
import { activeClip, isImported } from "#lib/sequenceProject.js";
import { transitionAlphas } from "#lib/transitions.js";

const OFF: Color = { r: 0, g: 0, b: 0 };

/**
 * Draw an effect clip at an absolute `frame`, returning a colour for each of `nodes`.
 * Time is measured from the clip's start, so any frame can be drawn without drawing the
 * ones before it.
 */
function drawEffect(
  clip: Clip,
  effect: EffectClipEffect,
  nodes: DisplayNode[],
  scenesByName: Record<string, Scene>,
  frame: number,
  stepTimeMs: number,
  patterns: Record<string, Color[]>,
  audio: AudioEnvelope,
  lyrics: LyricsTrack[],
): Light[] {
  const variant = findEffect(effect.effect)?.variants[effect.dimension];
  // From a newer LEDPlayr, perhaps
  if (!variant) return nodes.map(() => OFF);

  const scene =
    effect.dimension === "2d" && effect.projection_scene
      ? (scenesByName[effect.projection_scene] ?? null)
      : null;
  return variant.draw(effect.params, nodes, {
    t: (((frame - clip.start_frame) * stepTimeMs) / 1000) * clip.speed,
    step: Math.round((frame - clip.start_frame) * clip.speed),
    frame,
    stepTimeMs,
    scene,
    straightOn: effect.dimension === "2d" && effect.straight_on === true,
    audio,
    patterns,
    seed: hashString(clip.id),
    progress: Math.max(
      0,
      Math.min(1, (frame - clip.start_frame) / Math.max(1, clip.length_frames - 1)),
    ),
    sinceStart: frame - clip.start_frame,
    lyrics,
  });
}

function blendChannel(mode: BlendMode, base: number, top: number): number {
  switch (mode) {
    case "normal":
      return top;
    case "screen":
      return 255 - ((255 - base) * (255 - top)) / 255;
    case "darken":
      return Math.min(base, top);
    case "lighten":
      return Math.max(base, top);
    case "multiply":
      return (base * top) / 255;
    case "add":
      return Math.min(255, base + top);
  }
}

function blendColor(mode: BlendMode, base: Color, top: Color): Color {
  return {
    r: blendChannel(mode, base.r, top.r),
    g: blendChannel(mode, base.g, top.g),
    b: blendChannel(mode, base.b, top.b),
  };
}

/** Linearly mix `base` toward the blended result by `opacity` (0-100). */
function applyOpacity(base: Color, blended: Color, opacity: number): Color {
  const t = Math.max(0, Math.min(100, opacity)) / 100;
  return {
    r: base.r + (blended.r - base.r) * t,
    g: base.g + (blended.g - base.g) * t,
    b: base.b + (blended.b - base.b) * t,
  };
}

/** The models and submodels a layer covers, in order. */
export function resolveTarget(index: LayoutIndex, target: Layer["target"]): ResolvedMember[] {
  switch (target.type) {
    case "all":
      return index.layout.models
        .map((m) => resolveMember(index, m.id))
        .filter((m) => m !== undefined);
    case "model":
      return [resolveMember(index, target.model_id)].filter((m) => m !== undefined);
    case "submodel":
      return [resolveMember(index, target.model_id, target.submodel_id)].filter(
        (m) => m !== undefined,
      );
    case "group":
      return resolveGroup(index, target.group_id);
  }
}

/**
 * The sets of lights an effect runs over for a target. With "group" projection
 * it runs once across every member together. Otherwise each gets its own.
 */
export function targetNodeSets(index: LayoutIndex, target: Layer["target"]): DisplayNode[][] {
  const sets = resolveTarget(index, target).map((member) => member.nodes);
  const together = target.type === "group" && target.projection_mode === "group";
  return together ? [sets.flat()] : sets;
}

// Where a layer's lights are, seen straight on, for its clips' transitions. They're the
// same for every frame, so they're kept for each layout.
const positionCache = new WeakMap<LayoutIndex, Map<string, UV[]>>();

function transitionPositions(
  index: LayoutIndex,
  target: Layer["target"],
  nodes: DisplayNode[],
): UV[] {
  let byTarget = positionCache.get(index);
  if (!byTarget) positionCache.set(index, (byTarget = new Map()));
  const key = JSON.stringify(target);
  let uv = byTarget.get(key);
  if (!uv) byTarget.set(key, (uv = projectNodes(null, nodes, true)));
  return uv;
}

/**
 * Composite every layer/clip of `project` at `frame` into one color per light,
 * in the same order as `index.nodes`.
 *
 * Layers are painted in order, starting with every light off. Each
 * only touches the lights its target covers, so a submodel layered over its
 * model leaves the rest of the model as it was. Lights nothing touches are off.
 *
 * `patterns` is the gradient cache filled by `loadProjectPatterns`, keyed by
 * `${pattern}@${count}`.
 */
export function composite(
  project: SequenceProject,
  index: LayoutIndex,
  scenesByName: Record<string, Scene>,
  patterns: Record<string, Color[]>,
  frame: number,
  audioEnvelope: AudioEnvelope,
): Color[] {
  const result: Color[] = Array(index.nodes.length).fill(OFF);

  const evaluate = (clip: Clip, nodes: DisplayNode[]): Light[] =>
    isImported(clip.effect)
      ? importedColors(clip, clip.effect, nodes, frame, project.step_time_ms, index)
      : drawEffect(
          clip,
          clip.effect,
          nodes,
          scenesByName,
          frame,
          project.step_time_ms,
          patterns,
          audioEnvelope,
          project.lyrics,
        );

  for (const layer of project.layers) {
    const clip = activeClip(layer, frame);
    if (!clip) continue;

    const sets = targetNodeSets(index, layer.target);
    // A transition runs across all of the layer's lights together, so a wipe goes up the
    // whole house rather than up each model
    const all = sets.flat();
    const shown = transitionAlphas(
      clip,
      frame,
      all.map((n) => n.node),
      () => transitionPositions(index, layer.target, all),
      hashString(clip.id),
    );

    let offset = 0;
    for (const nodes of sets) {
      const first = offset;
      offset += nodes.length;
      if (nodes.length === 0) continue;
      const colors = evaluate(clip, nodes);
      nodes.forEach(({ node }, i) => {
        const light = colors[i];
        const blended = blendColor(layer.blend_mode, result[node], light);
        // Lights an effect leaves clear show what's below
        let opacity = light.a === undefined ? layer.opacity : layer.opacity * light.a;
        if (shown) opacity *= shown[first + i];
        result[node] = applyOpacity(result[node], blended, opacity);
      });
    }
  }

  return result;
}
