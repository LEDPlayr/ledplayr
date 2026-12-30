/**
 * Makes the parts of a project from what's asked for, checking all of it. The server
 * keeps a project as it's sent, so nothing else would notice a mistake.
 */
import type { Color, Scene } from "#lib/client/index.js";
import type { Dimension, EffectDefinition, Setting } from "#lib/effects.js";
import type { LayoutIndex } from "#lib/layout.js";
import type {
  BlendMode,
  Clip,
  ClipEffect,
  Layer,
  LayerTarget,
  SequenceProject,
} from "#lib/sequenceProject.js";
import type { Transition, TransitionDirection, TransitionKind } from "#lib/transitions.js";

import { Pattern } from "#lib/client/index.js";
import {
  DIMENSION_NAMES,
  dimensionsOf,
  EFFECTS,
  findEffect,
  getSetting,
  setSetting,
} from "#lib/effects.js";
import { newTransition, TRANSITIONS } from "#lib/transitions.js";
import { hexToRGB8, newId, rgb8ToHex } from "#lib/utils.js";

interface TransitionInput {
  kind: TransitionKind;
  seconds: number;
  direction?: TransitionDirection;
  softness?: number;
}

interface EffectInput {
  effect: string;
  dimension?: Dimension;
  settings?: Record<string, unknown>;
  camera?: string;
  top_down?: boolean;
}

export interface ClipInput extends EffectInput {
  start?: number;
  end?: number;
  starts?: number[];
  length?: number;
  speed?: number;
  transition_in?: TransitionInput;
  transition_out?: TransitionInput;
}

export interface LayerInput {
  target: string;
  group_as_one?: boolean;
  blend_mode?: BlendMode;
  opacity?: number;
  clips: ClipInput[];
}

const list = (names: string[]) => names.join(", ") || "none";
const quote = (name: string) => `"${name}"`;

/** Effects that show pictures need a browser, so aren't offered */
export const usable = (effect: EffectDefinition) => effect.group !== "Pictures";

export const effectOf = (id: string): EffectDefinition => {
  const effect = findEffect(id);
  if (effect && usable(effect)) return effect;
  if (effect) throw new Error(`${effect.name} shows pictures, so it's only for the web app`);
  throw new Error(
    `There's no effect called ${quote(id)}. There's ${list(EFFECTS.filter(usable).map((e) => e.id))}`,
  );
};

/** A model, group or submodel by its name or ID, or "all". A submodel is "Model / Part". */
export function findTarget({ layout }: LayoutIndex, name: string): LayerTarget {
  if (name.toLowerCase() === "all") return { type: "all" };
  const same = (a: string) => a.toLowerCase() === name.toLowerCase();
  const found: LayerTarget[] = [
    ...layout.models
      .filter((m) => m.id === name || same(m.name))
      .map((m) => ({ type: "model" as const, model_id: m.id })),
    ...layout.groups
      .filter((g) => g.id === name || same(g.name))
      .map((g) => ({ type: "group" as const, group_id: g.id })),
    ...layout.models.flatMap((m) =>
      m.submodels
        .filter((s) => s.id === name || same(`${m.name} / ${s.name}`))
        .map((s) => ({ type: "submodel" as const, model_id: m.id, submodel_id: s.id })),
    ),
  ];
  if (found.length === 1) return found[0];
  if (found.length > 1) {
    throw new Error(`More than one thing is called ${quote(name)}, so use its ID`);
  }
  throw new Error(
    `There's nothing in the layout called ${quote(name)}. Models: ${list(layout.models.map((m) => m.name))}. Groups: ${list(layout.groups.map((g) => g.name))}`,
  );
}

function toColor(value: unknown, what: string): Color {
  if (typeof value === "string" && /^#?[a-f\d]{6}$/i.test(value)) return hexToRGB8(value);
  const { r, g, b } = (value ?? {}) as Color;
  if ([r, g, b].every((v) => typeof v === "number" && v >= 0 && v <= 255)) return { r, g, b };
  throw new Error(`${what} should be a colour as "#rrggbb"`);
}

function toPalette(value: unknown, what: string) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${what} should be a list of colours, each as "#rrggbb"`);
  }
  return value.map((stop: unknown) => {
    const { color, position } = (stop ?? {}) as { color?: unknown; position?: unknown };
    if (color === undefined) return { color: toColor(stop, what) };
    if (position === undefined) return { color: toColor(color, what) };
    if (typeof position !== "number" || position < 0 || position > 1) {
      throw new Error(`${what}'s positions should be from 0 to 1`);
    }
    return { color: toColor(color, what), position };
  });
}

function toValue(setting: Setting, value: unknown, what: string): unknown {
  switch (setting.kind) {
    case "color":
      return value === null && setting.optional ? null : toColor(value, what);
    case "palette":
    case "colors":
      return toPalette(value, what);
    case "number": {
      const { min = -Infinity, max = Infinity } = setting;
      if (typeof value === "number" && value >= min && value <= max) return value;
      const range = [
        min > -Infinity && `at least ${min}`,
        max < Infinity && `at most ${max}`,
      ].filter(Boolean);
      throw new Error(
        `${what} should be a number${range.length ? `, ${range.join(" and ")}` : ""}`,
      );
    }
    case "choice":
      if (setting.options.some((o) => o.value === value)) return value;
      throw new Error(
        `${what} should be one of ${list(setting.options.map((o) => `${o.value}`))}`,
      );
    case "toggle":
      if (typeof value === "boolean") return value;
      throw new Error(`${what} should be true or false`);
    case "pattern":
      if ((Object.values(Pattern) as unknown[]).includes(value)) return value;
      throw new Error(`${what} should be one of ${list(Object.values(Pattern))}`);
    default:
      throw new Error(`${what} can only be chosen in the web app`);
  }
}

/** Colours as they're written here, to read more easily */
function readable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(readableStop);
  if (value === null || typeof value !== "object") return value;
  const { r, g, b } = value as Color;
  if (r !== undefined && g !== undefined && b !== undefined) return rgb8ToHex({ r, g, b });
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, readable(v)]));
}

/** A colour of a palette, with its position only if it has one */
function readableStop(stop: unknown): unknown {
  const { color, position } = (stop ?? {}) as { color?: unknown; position?: number };
  return color !== undefined && position === undefined ? readable(color) : readable(stop);
}

/** What can be set on an effect, for choosing from */
export function describeEffect(effect: EffectDefinition) {
  return {
    id: effect.id,
    name: effect.name,
    group: effect.group,
    dimensions: Object.fromEntries(
      dimensionsOf(effect).map((dimension) => {
        const variant = effect.variants[dimension]!;
        const defaults = variant.defaults();
        const settings = Object.fromEntries(
          variant.settings.map((setting) => {
            const { kind, key, ...rest } = setting;
            const { options, unless: _, step: __, ...about } = rest as Record<string, unknown>;
            return [
              key,
              {
                kind,
                ...about,
                ...(kind === "pattern" && { options: Object.values(Pattern) }),
                ...(Array.isArray(options) && {
                  options: (options as { value: unknown }[]).map((o) => o.value),
                }),
                default: readable(getSetting(defaults, key)),
              },
            ];
          }),
        );
        return [dimension, { runs: DIMENSION_NAMES[dimension], settings }];
      }),
    ),
  };
}

function buildEffect(input: EffectInput, scenes: Scene[]): ClipEffect {
  const effect = effectOf(input.effect);
  const dimensions = dimensionsOf(effect);
  const dimension = input.dimension ?? effect.preferred ?? dimensions[0];
  const variant = effect.variants[dimension];
  if (!variant) {
    throw new Error(`${effect.name} doesn't run in ${dimension}, only ${list(dimensions)}`);
  }
  const params = structuredClone(variant.defaults());
  for (const [key, value] of Object.entries(input.settings ?? {})) {
    const setting = variant.settings.find((s) => s.key === key);
    if (!setting) {
      throw new Error(
        `${effect.name} in ${dimension} has no setting ${quote(key)}. It has ${list(variant.settings.map((s) => s.key))}`,
      );
    }
    setSetting(params, key, toValue(setting, value, `${effect.name}'s ${key}`));
  }
  if (input.camera !== undefined && !scenes.some((s) => s.name === input.camera)) {
    throw new Error(
      `There's no camera called ${quote(input.camera)}. There's ${list(scenes.map((s) => s.name))}`,
    );
  }
  const seen = dimension === "2d";
  return {
    kind: "effect",
    effect: effect.id,
    dimension,
    params,
    projection_scene: seen ? (input.camera ?? null) : null,
    // The front of a house, rather than its roof, unless it's asked for
    ...(seen && { straight_on: input.camera === undefined && !input.top_down }),
  };
}

function buildTransition(input: TransitionInput, stepTimeMs: number): Transition {
  const option = TRANSITIONS.find((t) => t.kind === input.kind);
  const frames = Math.max(1, Math.round((input.seconds * 1000) / stepTimeMs));
  const transition = newTransition(input.kind, frames);
  if (input.direction !== undefined) {
    const directions = option?.directions?.map((d) => d.value) ?? [];
    if (!directions.includes(input.direction)) {
      throw new Error(`A ${input.kind} can go ${list(directions)}, not ${input.direction}`);
    }
    transition.direction = input.direction;
  }
  if (input.softness !== undefined) {
    if (!option?.edge) throw new Error(`A ${input.kind} has no edge to be soft`);
    transition.softness = input.softness;
  }
  return transition;
}

const toFrame = (seconds: number, stepTimeMs: number) =>
  Math.round((seconds * 1000) / stepTimeMs);

/** When each copy of a clip starts and ends, in frames */
function spans(input: ClipInput, stepTimeMs: number) {
  const { start, end, starts, length } = input;
  const at = (s: number) => toFrame(s, stepTimeMs);
  if (starts && length !== undefined && start === undefined && end === undefined) {
    return starts.map((s) => [at(s), at(s + length)]);
  }
  if (start !== undefined && end !== undefined && !starts && length === undefined) {
    return [[at(start), at(end)]];
  }
  throw new Error(`${input.effect} needs either start and end, or starts and length`);
}

export function buildClips(
  input: ClipInput,
  project: Pick<SequenceProject, "step_time_ms">,
  scenes: Scene[],
): Clip[] {
  const step = project.step_time_ms;
  return spans(input, step).map(([first, last]) => {
    const clip: Clip = {
      id: newId(),
      start_frame: first,
      length_frames: last - first,
      speed: input.speed ?? 1,
      effect: buildEffect(input, scenes),
    };
    if (input.transition_in) clip.transition_in = buildTransition(input.transition_in, step);
    if (input.transition_out) clip.transition_out = buildTransition(input.transition_out, step);
    checkTransitions(clip);
    return clip;
  });
}

function checkTransitions(clip: Clip) {
  const both = (clip.transition_in?.frames ?? 0) + (clip.transition_out?.frames ?? 0);
  if (both > clip.length_frames) {
    throw new Error("A clip is shorter than its transitions in and out together");
  }
}

export interface ClipChange extends Partial<EffectInput> {
  clip: string;
  start?: number;
  end?: number;
  speed?: number;
  transition_in?: TransitionInput | null;
  transition_out?: TransitionInput | null;
}

/** A clip with some things changed. A new effect or dimension starts from its defaults. */
export function changeClip(
  clip: Clip,
  change: ClipChange,
  stepTimeMs: number,
  scenes: Scene[],
): Clip {
  const { start, end, speed, transition_in, transition_out } = change;
  const { effect, dimension, settings, camera, top_down } = change;
  const next = structuredClone(clip);
  const last = end === undefined ? undefined : toFrame(end, stepTimeMs);
  const oldEnd = clip.start_frame + clip.length_frames;
  if (start !== undefined) next.start_frame = toFrame(start, stepTimeMs);
  // Moving only its start keeps its end where it is
  next.length_frames = (last ?? oldEnd) - next.start_frame;
  if (speed !== undefined) next.speed = speed;

  const old = clip.effect;
  if ([effect, dimension, settings, camera, top_down].some((v) => v !== undefined)) {
    if (old.kind !== "effect" && effect === undefined) {
      throw new Error("That clip shows another sequence, so it has no effect to change");
    }
    const same =
      old.kind === "effect" &&
      (effect ?? old.effect) === old.effect &&
      (dimension ?? old.dimension) === old.dimension;
    const built = buildEffect(
      {
        effect: effect ?? (old.kind === "effect" ? old.effect : ""),
        dimension: dimension ?? (same ? old.dimension : undefined),
        settings,
        camera,
        top_down,
      },
      scenes,
    );
    if (same && built.kind === "effect") {
      const params = structuredClone(old.params);
      for (const key of Object.keys(settings ?? {})) {
        setSetting(params, key, getSetting(built.params, key));
      }
      built.params = params;
      if (camera === undefined && top_down === undefined) {
        built.projection_scene = old.projection_scene;
        built.straight_on = old.straight_on;
      }
    }
    next.effect = built;
  }

  const transition = (t: TransitionInput) => buildTransition(t, stepTimeMs);
  if (transition_in === null) delete next.transition_in;
  else if (transition_in) next.transition_in = transition(transition_in);
  if (transition_out === null) delete next.transition_out;
  else if (transition_out) next.transition_out = transition(transition_out);
  checkTransitions(next);
  return next;
}

export function buildLayer(
  input: LayerInput,
  project: Pick<SequenceProject, "step_time_ms">,
  index: LayoutIndex,
  scenes: Scene[],
): Layer {
  const target = findTarget(index, input.target);
  if (input.group_as_one !== undefined) {
    if (target.type !== "group") throw new Error(`${input.target} isn't a group`);
    target.projection_mode = input.group_as_one ? "group" : "per_model";
  }
  return {
    id: newId(),
    target,
    blend_mode: input.blend_mode ?? "normal",
    opacity: input.opacity ?? 100,
    clips: input.clips
      .flatMap((clip) => buildClips(clip, project, scenes))
      .sort((a, b) => a.start_frame - b.start_frame),
  };
}

/** Refuses a project with clips that couldn't be there in the editor */
export function checkProject(project: SequenceProject) {
  const seconds = (frame: number) =>
    `${((frame * project.step_time_ms) / 1000).toFixed(3).replace(/\.?0+$/, "")} s`;
  const lanes = [
    ...project.layers.map((layer, i) => ({
      name: `Layer ${i + 1} from the bottom`,
      clips: layer.clips,
    })),
    { name: "The audio", clips: project.audio_clips },
  ];
  for (const { name, clips } of lanes) {
    const sorted = [...clips].sort((a, b) => a.start_frame - b.start_frame);
    sorted.forEach((clip, i) => {
      const { start_frame: start, length_frames: length } = clip;
      if (start < 0 || length < 1) {
        throw new Error(
          `A clip from ${seconds(start)} to ${seconds(start + length)} has no length`,
        );
      }
      const next = sorted[i + 1];
      if (next && start + length > next.start_frame) {
        throw new Error(
          `${name} has a clip from ${seconds(start)} to ${seconds(start + length)} that overlaps the one at ${seconds(next.start_frame)}. Clips that overlap go on layers of their own.`,
        );
      }
    });
  }
}

/** A project, in seconds and with names, without what's only for the editor */
export function describeProject(project: SequenceProject, { layout }: LayoutIndex) {
  const seconds = (frame: number) => Math.round(frame * project.step_time_ms) / 1000;
  const span = (c: { start_frame: number; length_frames: number }) => ({
    start: seconds(c.start_frame),
    end: seconds(c.start_frame + c.length_frames),
  });
  const targetName = (target: LayerTarget) => {
    if (target.type === "all") return "all";
    if (target.type === "group") {
      return layout.groups.find((g) => g.id === target.group_id)?.name ?? "(deleted)";
    }
    const model = layout.models.find((m) => m.id === target.model_id);
    if (target.type === "model" || !model) return model?.name ?? "(deleted)";
    const part = model.submodels.find((s) => s.id === target.submodel_id);
    return `${model.name} / ${part?.name ?? "(deleted)"}`;
  };
  const transition = (t?: Transition) =>
    t && { ...t, frames: undefined, seconds: seconds(t.frames) };
  return {
    name: project.name,
    frames_per_second: 1000 / project.step_time_ms,
    audio: project.audio_clips.map((c) => ({
      file: c.file,
      ...span(c),
      from: c.source_offset_seconds,
    })),
    chapters: (project.markers ?? []).map((m) => ({
      name: m.name,
      start: seconds(m.frame),
      repeat: m.repeat,
      times: m.times,
    })),
    lyrics: project.lyrics.map((t) => ({
      name: t.name,
      lines: t.phrases.map((p) => ({ text: p.text, ...span(p) })),
    })),
    layers: project.layers.map((layer) => ({
      id: layer.id,
      target: targetName(layer.target),
      ...(layer.target.type === "group" && {
        group_as_one: layer.target.projection_mode === "group",
      }),
      blend_mode: layer.blend_mode,
      opacity: layer.opacity,
      clips: layer.clips.map((clip) => ({
        id: clip.id,
        ...span(clip),
        ...(clip.effect.kind === "imported"
          ? { sequence: clip.effect.sequence }
          : {
              effect: clip.effect.effect,
              dimension: clip.effect.dimension,
              settings: readable(clip.effect.params),
              camera: clip.effect.projection_scene ?? undefined,
            }),
        speed: clip.speed === 1 ? undefined : clip.speed,
        transition_in: transition(clip.transition_in),
        transition_out: transition(clip.transition_out),
      })),
    })),
  };
}
