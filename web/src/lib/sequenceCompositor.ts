import type { AudioEnvelope } from "#lib/audioEnvelope.js";
import type { Color, Model, ModelGroup, Scene, Submodel } from "#lib/client/index.js";
import type { DisplayNode } from "#lib/displayMap.js";
import type { BlendMode, Clip, Layer, SequenceProject } from "#lib/sequenceProject.js";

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
import { projectNodes } from "#lib/projection.js";
import { activeClip, isEffect2D, isEffect3D } from "#lib/sequenceProject.js";
import { nodesForSubmodel } from "#lib/submodels.js";
import { rotate } from "#lib/utils.js";

const GRAY: Color = { r: 25, g: 25, b: 25 };

/** A model's node range, in the same (start, len) node-index convention used
 * by `player.rs::tester` and the DDP channel layout: node index
 * `(StartChannel-1)/3 .. +ChannelCount/3`. Exported for the Submodels page
 * (`#lib/submodels.ts`'s sibling `nodesForSubmodel`), which needs the same
 * whole-model node set to scope its 3D picker to one model at a time. */
function nodeRange(model: Model): { start: number; len: number } {
  return { start: (model.StartChannel - 1) / 3, len: model.ChannelCount / 3 };
}

export function nodesForModel(model: Model, displayNodes: DisplayNode[]): DisplayNode[] {
  const { start, len } = nodeRange(model);
  return displayNodes.filter((n) => n.node >= start && n.node < start + len);
}

/**
 * Evaluate a 1D-effect clip (Solid/Chase/Pattern/MovingPattern/CustomPattern)
 * at a given absolute `frame`, for `count` nodes. Mirrors the branching
 * logic of `TestModel.svelte`/`display/+page.svelte`'s existing `colors`
 * derivation, but time is driven by `frame - clip.start_frame`
 * (clip-relative) rather than a free-running `offset`, so any frame can be
 * evaluated directly without replaying earlier ones.
 *
 * Takes `count: number` rather than a `Model` so it can be evaluated once
 * over a group's *combined* node count for cascade mode (Step 8.9), not
 * just a single model's own count.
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
    const data: Color[] = Array(count).fill(GRAY);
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

  return Array(count).fill(GRAY);
}

/**
 * Evaluate a 2D-effect clip (Rain/Puddles/Fire/Explosion) at a given
 * absolute `frame`, over an arbitrary `nodes` list. Nodes are projected to
 * normalized `u,v` via the clip's chosen saved camera `Scene` (or a
 * top-down fallback), then each effect function is sampled at `t` =
 * seconds elapsed since the clip's `start_frame`. Output is always exactly
 * `outputLen` long (any slot with no corresponding node left as the
 * background gray), with `toOutputIndex` mapping each input node to its
 * slot in that output - so this always concatenates cleanly with every
 * other model/clip's output regardless of what `nodes`/`outputLen`/
 * `toOutputIndex` represent.
 *
 * Deliberately takes the node list and index mapping as parameters rather
 * than deriving them from a single `Model` internally (the node/
 * projection-side equivalent of `evaluate1DClip`'s `count` parameter) - so
 * a group's cascade mode can later project the *union* of every member's
 * nodes together and slice the result back out per member (Step 8.11),
 * without this function needing to know about models or groups at all.
 */
function evaluate2DClip(
  clip: Clip,
  nodes: DisplayNode[],
  outputLen: number,
  toOutputIndex: (node: DisplayNode) => number,
  scenesByName: Record<string, Scene>,
  frame: number,
  stepTimeMs: number,
  audioEnvelope: AudioEnvelope,
): Color[] {
  const result: Color[] = Array(outputLen).fill(GRAY);

  if (!isEffect2D(clip.effect)) {
    return result;
  }

  const effect = clip.effect;
  if (nodes.length === 0) {
    return result;
  }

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

  nodes.forEach((n, i) => {
    const { u, v } = uvs[i];
    const outIndex = toOutputIndex(n);
    if (outIndex < 0 || outIndex >= outputLen) {
      return;
    }

    switch (effect.effect) {
      case "rain":
        result[outIndex] = rain(u, v, t, effect.params);
        break;
      case "puddles":
        result[outIndex] = puddles(u, v, t, effect.params);
        break;
      case "fire":
        result[outIndex] = fire(u, v, t, effect.params);
        break;
      case "explosion":
        result[outIndex] = explosion(u, v, t, effect.params);
        break;
      case "plasma":
        result[outIndex] = plasma(u, v, t, effect.params);
        break;
      case "ripples":
        result[outIndex] = ripples(u, v, t, effect.params);
        break;
      case "twinkle":
        result[outIndex] = twinkle(u, v, t, effect.params);
        break;
      case "spiral":
        result[outIndex] = spiral(u, v, t, effect.params);
        break;
      case "bars":
        result[outIndex] = bars(u, v, t, effect.params);
        break;
      case "meteors":
        result[outIndex] = meteors(u, v, t, effect.params);
        break;
      case "vu_bars":
        result[outIndex] = vuBars(u, v, energy, effect.params);
        break;
      case "beat_strobe":
        result[outIndex] = beatStrobe(u, v, secondsSinceBeat, effect.params);
        break;
      case "spectrum_wash":
        result[outIndex] = spectrumWash(u, v, energy, effect.params);
        break;
      case "fireworks":
        result[outIndex] = fireworks(u, v, t, effect.params);
        break;
      case "lightning":
        result[outIndex] = lightning(u, v, t, effect.params);
        break;
    }
  });

  return result;
}

/**
 * Evaluate a 3D-effect clip (Milestone 5's `effect3d` family - true
 * volumetric effects sampling real node `x,y,z` directly) at a given
 * absolute `frame`. Deliberately skips `projectNodes`/`scenesByName`
 * entirely - unlike `evaluate2DClip`, there's no camera projection step,
 * since these effects are defined in terms of real world distance/position
 * and therefore look identical from every camera angle by construction.
 */
function evaluate3DClip(
  clip: Clip,
  nodes: DisplayNode[],
  outputLen: number,
  toOutputIndex: (node: DisplayNode) => number,
  frame: number,
  stepTimeMs: number,
): Color[] {
  const result: Color[] = Array(outputLen).fill(GRAY);

  if (!isEffect3D(clip.effect)) {
    return result;
  }

  const effect = clip.effect;
  const t = (((frame - clip.start_frame) * stepTimeMs) / 1000) * clip.speed;

  for (const n of nodes) {
    const outIndex = toOutputIndex(n);
    if (outIndex < 0 || outIndex >= outputLen) {
      continue;
    }

    switch (effect.effect) {
      case "rain3d":
        result[outIndex] = rain3d(n.x, n.y, n.z, t, effect.params);
        break;
      case "shockwave3d":
        result[outIndex] = shockwave3d(n.x, n.y, n.z, t, effect.params);
        break;
      case "orbit3d":
        result[outIndex] = orbit3d(n.x, n.y, n.z, t, effect.params);
        break;
      case "volumetric_noise":
        result[outIndex] = volumetricNoise(n.x, n.y, n.z, t, effect.params);
        break;
    }
  }

  return result;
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

/** This model's position within its group's combined cascade range, only
 * present when a layer's target is `type: "group"` with
 * `projection_mode: "group"`. `totalCount`/`offset` drive 1D cascade;
 * `unionNodes` (every group member's real display-map nodes, concatenated
 * in group order - shared across every member's `GroupCascade`) drives 2D
 * cascade, since 2D projection needs real node identity/positions rather
 * than an arithmetic channel count. */
interface GroupCascade {
  totalCount: number;
  offset: number;
  unionNodes: DisplayNode[];
}

/**
 * One target model touched by a single layer, with the real nodes that
 * touch covers for that model. `kind` distinguishes a whole-model
 * contribution (`nodes` may legitimately be sparser than the model's
 * `ChannelCount/3` if display-map coverage is incomplete - 1D effects
 * deliberately don't depend on `nodes` at all in that case, staying purely
 * arithmetic, exactly as before submodels existed) from a submodel
 * contribution (`nodes` *is* the submodel's real, possibly non-contiguous
 * node set - there's no arithmetic equivalent, so 1D effects index through
 * `nodes` directly here).
 */
interface Contribution {
  modelName: string;
  kind: "model" | "submodel";
  nodes: DisplayNode[];
  cascade: GroupCascade | undefined;
}

/** Resolves a single layer's `target` to zero or more per-model
 * `Contribution`s: one for a `"model"`/`"submodel"` target, or one per
 * resolved member for a `"group"` target (whole-model and submodel members
 * mixed freely). A `"group"` target's `projection_mode: "group"` shares one
 * `GroupCascade` across every member's contribution, the same way a single
 * whole-model target's cascade worked before groups could contain
 * submodels. */
function resolveContributions(
  target: Layer["target"],
  modelsByName: Map<string, Model>,
  groupsByName: Map<string, ModelGroup>,
  submodelsByKey: Map<string, Submodel>,
  displayNodes: DisplayNode[],
): Contribution[] {
  if (target.type === "model") {
    const m = modelsByName.get(target.name);
    if (!m) return [];
    return [
      {
        modelName: target.name,
        kind: "model",
        nodes: nodesForModel(m, displayNodes),
        cascade: undefined,
      },
    ];
  }

  if (target.type === "submodel") {
    const submodel = submodelsByKey.get(`${target.model}/${target.submodel}`);
    if (!submodel) return [];
    return [
      {
        modelName: target.model,
        kind: "submodel",
        nodes: nodesForSubmodel(submodel, displayNodes),
        cascade: undefined,
      },
    ];
  }

  const group = groupsByName.get(target.name);
  if (!group) return [];

  interface ResolvedMember {
    modelName: string;
    kind: "model" | "submodel";
    count1D: number;
    nodes: DisplayNode[];
  }
  const members: ResolvedMember[] = [];
  for (const member of group.members) {
    if (member.kind === "model") {
      const m = modelsByName.get(member.name);
      if (!m) continue;
      members.push({
        modelName: member.name,
        kind: "model",
        count1D: m.ChannelCount / 3,
        nodes: nodesForModel(m, displayNodes),
      });
    } else {
      const submodel = submodelsByKey.get(`${member.model}/${member.submodel}`);
      if (!submodel) continue;
      members.push({
        modelName: member.model,
        kind: "submodel",
        count1D: submodel.nodes.length,
        nodes: nodesForSubmodel(submodel, displayNodes),
      });
    }
  }

  if (target.projection_mode !== "group") {
    // "per_model" (the default): each member evaluated independently, no
    // shared cascade - identical to targeting each member directly.
    return members.map((m) => ({
      modelName: m.modelName,
      kind: m.kind,
      nodes: m.nodes,
      cascade: undefined,
    }));
  }

  const totalCount = members.reduce((sum, m) => sum + m.count1D, 0);
  const unionNodes = members.flatMap((m) => m.nodes);

  let offset = 0;
  const contributions: Contribution[] = [];
  for (const m of members) {
    contributions.push({
      modelName: m.modelName,
      kind: m.kind,
      nodes: m.nodes,
      cascade: { totalCount, offset, unionNodes },
    });
    offset += m.count1D;
  }
  return contributions;
}

/**
 * Evaluate one layer's clip against one of its resolved `Contribution`s,
 * returning a *sparse* map of local output index (within `model`'s own
 * `ChannelCount/3` slice) to `Color` - only positions this contribution
 * actually touches are present, so a caller blending several contributions
 * onto the same model never has to guess which positions were meant to
 * pass through untouched (the whole point of supporting a submodel
 * covering only *part* of a model, unlike every target before it).
 */
function evaluateLayer(
  layer: Layer,
  model: Model,
  contribution: Contribution,
  frame: number,
  patterns: Record<string, Color[]>,
  scenesByName: Record<string, Scene>,
  stepTimeMs: number,
  audioEnvelope: AudioEnvelope,
): Map<number, Color> {
  const { start, len } = nodeRange(model);
  const { kind, nodes, cascade } = contribution;
  const result = new Map<number, Color>();

  const clip = activeClip(layer, frame);
  if (!clip) {
    return result;
  }

  if (isEffect2D(clip.effect)) {
    if (cascade) {
      // Project the *union* of every member's real nodes together (one
      // shared u,v bounding box for the whole group), then slice the
      // result back out by real node identity - unlike 1D cascade, an
      // arithmetic offset/count isn't enough here since display-map
      // coverage can be sparse.
      const unionIndexByNode = new Map(cascade.unionNodes.map((n, i) => [n.node, i]));
      const combined = evaluate2DClip(
        clip,
        cascade.unionNodes,
        cascade.unionNodes.length,
        (n) => unionIndexByNode.get(n.node) ?? -1,
        scenesByName,
        frame,
        stepTimeMs,
        audioEnvelope,
      );
      for (const n of nodes) {
        const unionIndex = unionIndexByNode.get(n.node);
        if (unionIndex === undefined) continue;
        result.set(n.node - start, combined[unionIndex]);
      }
      return result;
    }

    const nodeIndex = new Map(nodes.map((n, i) => [n.node, i]));
    const colors = evaluate2DClip(
      clip,
      nodes,
      nodes.length,
      (n) => nodeIndex.get(n.node) ?? -1,
      scenesByName,
      frame,
      stepTimeMs,
      audioEnvelope,
    );
    nodes.forEach((n, i) => result.set(n.node - start, colors[i]));
    return result;
  }

  if (isEffect3D(clip.effect)) {
    // No cascade/group-projection support for 3D effects - a 3D effect on
    // a group target evaluates each member independently against its own
    // real node positions, same as every other target shape.
    const nodeIndex = new Map(nodes.map((n, i) => [n.node, i]));
    const colors = evaluate3DClip(
      clip,
      nodes,
      nodes.length,
      (n) => nodeIndex.get(n.node) ?? -1,
      frame,
      stepTimeMs,
    );
    nodes.forEach((n, i) => result.set(n.node - start, colors[i]));
    return result;
  }

  // 1D effects.
  if (kind === "model") {
    // Purely arithmetic, exactly as before submodels existed - doesn't
    // depend on real display-map coverage at all.
    if (cascade) {
      const combined = evaluate1DClip(clip, cascade.totalCount, frame, patterns);
      combined.slice(cascade.offset, cascade.offset + len).forEach((c, i) => result.set(i, c));
      return result;
    }
    evaluate1DClip(clip, len, frame, patterns).forEach((c, i) => result.set(i, c));
    return result;
  }

  // Submodel: no arithmetic equivalent - index through the submodel's own
  // (real, possibly non-contiguous) node list directly.
  if (cascade) {
    const combined = evaluate1DClip(clip, cascade.totalCount, frame, patterns);
    nodes.forEach((n, i) => result.set(n.node - start, combined[cascade.offset + i]));
    return result;
  }
  const colors = evaluate1DClip(clip, nodes.length, frame, patterns);
  nodes.forEach((n, i) => result.set(n.node - start, colors[i]));
  return result;
}

/**
 * Evaluate and blend every `(layer, contribution)` entry touching one
 * `model`, in order, onto a fresh gray base. Each entry only writes the
 * local indices its own `Contribution.nodes` cover (via `evaluateLayer`'s
 * sparse `Map` result) - so a submodel-targeted layer blends only its own
 * nodes, leaving every other position exactly as earlier entries left it,
 * which is what makes "whole model below, submodel on top" (or any other
 * mix/order of model, group, and submodel targets sharing a model)
 * blend correctly instead of one clobbering the other's untouched nodes.
 */
function compositeModelEntries(
  entries: { layer: Layer; contribution: Contribution }[],
  model: Model,
  frame: number,
  patterns: Record<string, Color[]>,
  scenesByName: Record<string, Scene>,
  stepTimeMs: number,
  audioEnvelope: AudioEnvelope,
): Color[] {
  const count = model.ChannelCount / 3;
  const result: Color[] = Array(count).fill(GRAY);

  for (const { layer, contribution } of entries) {
    const layerColors = evaluateLayer(
      layer,
      model,
      contribution,
      frame,
      patterns,
      scenesByName,
      stepTimeMs,
      audioEnvelope,
    );
    for (const [i, color] of layerColors) {
      if (i < 0 || i >= count) continue;
      const blended = blendColor(layer.blend_mode, result[i], color);
      result[i] = applyOpacity(result[i], blended, layer.opacity);
    }
  }

  return result;
}

/**
 * Composite every layer/clip of `project` at `frame` into one flat per-node
 * `Color[]`, concatenated in `StartChannel` order - the same convention
 * `display/+page.svelte`'s `colors` derived value uses today, so the result
 * feeds directly into `<VirtualDisplay colors .../>`.
 *
 * A single flat pass over `project.layers`, in order: each layer resolves
 * to zero or more per-model `Contribution`s (`resolveContributions`), which
 * get grouped by model and blended in project order (`compositeModelEntries`).
 * Order only matters where two layers actually touch the same node - which
 * falls out naturally here since every layer touching a given model is
 * blended in the same relative order it appears in `project.layers`, no
 * separate per-target bucketing needed.
 *
 * Iterates *every* model, not just the ones some layer targets: a model the
 * user hasn't touched yet still needs to contribute its `ChannelCount/3`
 * worth of background-gray entries, otherwise the output would be shorter
 * than `VirtualDisplay`'s point cloud (which always covers every model) and
 * colors would misalign against the wrong nodes - and a baked fseq's
 * `channel_count` would be wrong (missing whole models' worth of channels)
 * if it only covered touched models.
 *
 * Note: `patterns` (the gradient cache keyed `${pattern}@${count}`, as
 * populated by `getTestPattern`) is required here for 1D Pattern/
 * MovingPattern clips even though it wasn't listed in the original design
 * sketch's signature - `evaluate1DClip` can't resolve those without it.
 */
export function composite(
  project: SequenceProject,
  models: Model[],
  displayNodes: DisplayNode[],
  scenesByName: Record<string, Scene>,
  patterns: Record<string, Color[]>,
  groups: ModelGroup[],
  submodels: Submodel[],
  frame: number,
  audioEnvelope: AudioEnvelope,
): Color[] {
  const modelsByName = new Map(models.map((m) => [m.Name, m]));
  const groupsByName = new Map(groups.map((g) => [g.name, g]));
  const submodelsByKey = new Map(submodels.map((s) => [`${s.model}/${s.name}`, s]));

  const entriesByModel = new Map<string, { layer: Layer; contribution: Contribution }[]>();

  for (const layer of project.layers) {
    const contributions = resolveContributions(
      layer.target,
      modelsByName,
      groupsByName,
      submodelsByKey,
      displayNodes,
    );
    for (const contribution of contributions) {
      const list = entriesByModel.get(contribution.modelName) ?? [];
      list.push({ layer, contribution });
      entriesByModel.set(contribution.modelName, list);
    }
  }

  const orderedModels = [...models].sort((a, b) => a.StartChannel - b.StartChannel);

  return orderedModels.flatMap((model) => {
    const entries = entriesByModel.get(model.Name);
    if (!entries || entries.length === 0) {
      return Array(model.ChannelCount / 3).fill(GRAY);
    }
    return compositeModelEntries(
      entries,
      model,
      frame,
      patterns,
      scenesByName,
      project.step_time_ms,
      audioEnvelope,
    );
  });
}
