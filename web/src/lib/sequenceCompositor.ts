import type { AudioEnvelope } from "#lib/audioEnvelope.js";
import type { Color, Scene } from "#lib/client/index.js";
import type { DisplayNode, LayoutIndex, ResolvedMember } from "#lib/layout.js";
import type {
  BlendMode,
  Clip,
  Effect2DClipEffect,
  Effect3DClipEffect,
  Layer,
  SequenceProject,
} from "#lib/sequenceProject.js";

import { secondsSinceLastBeat } from "#lib/audioEnvelope.js";
import {
  bars,
  beatStrobe,
  explosion,
  fire,
  fireworks,
  lightning,
  meteors,
  plasma,
  puddles,
  rain,
  ripples,
  spectrumWash,
  spiral,
  twinkle,
  vuBars,
} from "#lib/effects2d.js";
import { orbit3d, rain3d, shockwave3d, volumetricNoise } from "#lib/effects3d.js";
import { importedColors } from "#lib/importedFrames.js";
import { resolveGroup, resolveMember } from "#lib/layout.js";
import { projectNodes } from "#lib/projection.js";
import { activeClip, isEffect2D, isEffect3D, isImported } from "#lib/sequenceProject.js";
import { rotate } from "#lib/utils.js";

const OFF: Color = { r: 0, g: 0, b: 0 };

/**
 * Evaluate a 1D-effect clip (Solid/Chase/Pattern/MovingPattern/CustomPattern)
 * at a given absolute `frame`, for `count` nodes. Mirrors the branching
 * logic of `TestModel.svelte`/`display/+page.svelte`'s existing `colors`
 * derivation, but time is driven by `frame - clip.start_frame`
 * (clip-relative) rather than a free-running `offset`, so any frame can be
 * evaluated directly without replaying earlier ones.
 */
function evaluate1DClip(
  clip: Clip,
  count: number,
  frame: number,
  patterns: Record<string, Color[]>,
): Color[] {
  const s = clip.effect;
  const relativeFrame = Math.round((frame - clip.start_frame) * clip.speed);

  if ("solid" in s) {
    return Array(count).fill(s.solid);
  } else if ("chase" in s) {
    const data: Color[] = Array(count).fill(OFF);
    const width = Math.min(s.chase.width, count);
    for (let i = 0; i < width; i++) {
      data[i] = s.chase.color;
    }
    return rotate(data, relativeFrame);
  } else if ("pattern" in s) {
    const p = patterns[`${s.pattern}@${count}`];
    if (p) {
      return p;
    }
  } else if ("moving_pattern" in s) {
    const p = patterns[`${s.moving_pattern}@${count}`];
    if (p) {
      return rotate(p, relativeFrame);
    }
  } else if ("custom_pattern" in s) {
    if (s.custom_pattern.length === count) {
      return s.custom_pattern;
    }
  } else if ("custom_moving_pattern" in s) {
    if (s.custom_moving_pattern.length === count) {
      return rotate(s.custom_moving_pattern, relativeFrame);
    }
  }

  return Array(count).fill(OFF);
}

/**
 * Evaluate a 2D-effect clip at a given absolute `frame`, returning a color for
 * each of `nodes`. They're projected together to normalized `u,v` via the
 * clip's chosen saved camera `Scene` (or a top-down fallback), then each
 * effect function is sampled at `t` = seconds elapsed since the clip's
 * `start_frame`.
 */
function evaluate2DClip(
  clip: Clip,
  effect: Effect2DClipEffect,
  nodes: DisplayNode[],
  scenesByName: Record<string, Scene>,
  frame: number,
  stepTimeMs: number,
  audioEnvelope: AudioEnvelope,
): Color[] {
  const scene = effect.projection_scene
    ? (scenesByName[effect.projection_scene] ?? null)
    : null;
  const uvs = projectNodes(scene, nodes);
  const t = (((frame - clip.start_frame) * stepTimeMs) / 1000) * clip.speed;

  // Frame-indexed inputs for the audio-reactive effects below - computed
  // once per clip evaluation, not per node, since they don't vary with u/v.
  const clampedFrame = Math.max(0, Math.min(audioEnvelope.frameCount - 1, frame));
  const energy = {
    bass: audioEnvelope.bass[clampedFrame] ?? 0,
    mid: audioEnvelope.mid[clampedFrame] ?? 0,
    treble: audioEnvelope.treble[clampedFrame] ?? 0,
  };
  const beatStrobeMaxLookback =
    effect.effect === "beat_strobe" ? Math.ceil((effect.params.decay * 1000) / stepTimeMs) : 0;
  const secondsSinceBeat = secondsSinceLastBeat(
    audioEnvelope,
    clampedFrame,
    stepTimeMs,
    beatStrobeMaxLookback,
  );

  return uvs.map(({ u, v }) => {
    switch (effect.effect) {
      case "rain":
        return rain(u, v, t, effect.params);
      case "puddles":
        return puddles(u, v, t, effect.params);
      case "fire":
        return fire(u, v, t, effect.params);
      case "explosion":
        return explosion(u, v, t, effect.params);
      case "plasma":
        return plasma(u, v, t, effect.params);
      case "ripples":
        return ripples(u, v, t, effect.params);
      case "twinkle":
        return twinkle(u, v, t, effect.params);
      case "spiral":
        return spiral(u, v, t, effect.params);
      case "bars":
        return bars(u, v, t, effect.params);
      case "meteors":
        return meteors(u, v, t, effect.params);
      case "vu_bars":
        return vuBars(u, v, energy, effect.params);
      case "beat_strobe":
        return beatStrobe(u, v, secondsSinceBeat, effect.params);
      case "spectrum_wash":
        return spectrumWash(u, v, energy, effect.params);
      case "fireworks":
        return fireworks(u, v, t, effect.params);
      case "lightning":
        return lightning(u, v, t, effect.params);
    }
  });
}

/**
 * Evaluate a 3D-effect clip at a given absolute `frame`, returning a color for
 * each of `nodes`. Unlike `evaluate2DClip` there's no camera involved, since
 * these effects are defined by real position and distance, and so look the
 * same from every angle.
 */
function evaluate3DClip(
  clip: Clip,
  effect: Effect3DClipEffect,
  nodes: DisplayNode[],
  frame: number,
  stepTimeMs: number,
): Color[] {
  const t = (((frame - clip.start_frame) * stepTimeMs) / 1000) * clip.speed;

  return nodes.map((n) => {
    switch (effect.effect) {
      case "rain3d":
        return rain3d(n.x, n.y, n.z, t, effect.params);
      case "shockwave3d":
        return shockwave3d(n.x, n.y, n.z, t, effect.params);
      case "orbit3d":
        return orbit3d(n.x, n.y, n.z, t, effect.params);
      case "volumetric_noise":
        return volumetricNoise(n.x, n.y, n.z, t, effect.params);
    }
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

  const evaluate = (clip: Clip, nodes: DisplayNode[]): Color[] => {
    const effect = clip.effect;
    if (isEffect2D(effect)) {
      return evaluate2DClip(
        clip,
        effect,
        nodes,
        scenesByName,
        frame,
        project.step_time_ms,
        audioEnvelope,
      );
    }
    if (isEffect3D(effect)) {
      return evaluate3DClip(clip, effect, nodes, frame, project.step_time_ms);
    }
    if (isImported(effect)) {
      return importedColors(clip, effect, nodes, frame, project.step_time_ms, index);
    }
    return evaluate1DClip(clip, nodes.length, frame, patterns);
  };

  for (const layer of project.layers) {
    const clip = activeClip(layer, frame);
    if (!clip) continue;

    for (const nodes of targetNodeSets(index, layer.target)) {
      if (nodes.length === 0) continue;
      const colors = evaluate(clip, nodes);
      nodes.forEach(({ node }, i) => {
        const blended = blendColor(layer.blend_mode, result[node], colors[i]);
        result[node] = applyOpacity(result[node], blended, layer.opacity);
      });
    }
  }

  return result;
}
