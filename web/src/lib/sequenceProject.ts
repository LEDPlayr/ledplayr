import type { Marker } from "#lib/chapters.js";
import type { Color, Pattern } from "#lib/client/index.js";
import type { Dimension } from "#lib/effects.js";
import type { LyricsTrack } from "#lib/lipSync.js";
import type { Transition } from "#lib/transitions.js";

import { DIMENSION_LABELS, dimensionsOf, findEffect } from "#lib/effects.js";
import { lyricsEnd, retimeTrack } from "#lib/lipSync.js";
import { rescaleTransitions } from "#lib/transitions.js";
import { newId } from "#lib/utils.js";

export type BlendMode = "normal" | "screen" | "darken" | "lighten" | "multiply" | "add";

/** The version of the project format that's saved */
export const PROJECT_VERSION = 3;

/** An effect from `#lib/effects.ts`, run in one of its dimensions */
export interface EffectClipEffect {
  kind: "effect";
  /** The effect's `id` */
  effect: string;
  dimension: Dimension;
  params: Record<string, unknown>;
  /** The camera a 2D effect is seen through, or `null` for top-down */
  projection_scene: string | null;
  /** A 2D effect is seen straight on, whatever `projection_scene` is. Unset in projects
   * from before it. */
  straight_on?: boolean;
}

/** Frames of another sequence, such as one imported from xLights. Each light shows
 * what it did in that sequence. */
export interface ImportedClipEffect {
  kind: "imported";
  sequence: string;
  /** How far into the sequence the clip starts */
  offset_ms: number;
}

export type ClipEffect = EffectClipEffect | ImportedClipEffect;

export function effectName(effect: ClipEffect): string {
  if (isImported(effect)) return effect.sequence;
  const definition = findEffect(effect.effect);
  if (!definition) return effect.effect;
  if (definition.id === "pattern") {
    const { pattern, moving, custom } = effect.params as {
      pattern?: Pattern;
      moving?: boolean;
      custom?: Color[];
    };
    return `${moving ? "Moving pattern" : "Pattern"}: ${custom ? "custom" : pattern}`;
  }
  return dimensionsOf(definition).length > 1
    ? `${definition.name} (${DIMENSION_LABELS[effect.dimension]})`
    : definition.name;
}

export function isImported(effect: ClipEffect): effect is ImportedClipEffect {
  return effect.kind === "imported";
}

/** The new names of effects in projects saved before there was one list of them */
const RENAMED: Record<string, string> = {
  vu_bars: "level_meter",
  rain3d: "rain",
  shockwave3d: "ripples",
  orbit3d: "spiral",
  volumetric_noise: "plasma",
};

/** 3D effects that were briefly separate, and became the 3D side of a 2D one */
const MERGED: Record<string, string> = {
  shockwave: "ripples",
  orbit: "spiral",
  volumetric_noise: "plasma",
};

/**
 * Twinkle was a 2D effect that lit lights near each other fully on and off together. It's
 * now one where each light fades in and out by itself, which looks the most like it.
 */
function newTwinkle(old: Record<string, unknown>): EffectClipEffect {
  const rate = typeof old.rate === "number" && old.rate > 0 ? old.rate : 4;
  return {
    kind: "effect",
    effect: "twinkle",
    dimension: "any",
    params: {
      palette: [{ color: old.color }],
      background: old.background ?? null,
      density: old.density,
      duration: 1 / rate,
    },
    projection_scene: null,
  };
}

/**
 * A clip's effect in the current format. Before version 2, 1D effects were saved as the
 * server's test patterns, and 2D and 3D effects separately.
 */
/** Effects that light every light the same, so were the same in 2D as on each light, and
 * are now only on each light */
const SAME_ON_EACH_LIGHT = ["beat_strobe", "spectrum_wash"];

export function convertEffect(raw: unknown): ClipEffect {
  const converted = convertFormat(raw);
  if (
    converted.kind === "effect" &&
    converted.dimension === "2d" &&
    SAME_ON_EACH_LIGHT.includes(converted.effect)
  )
    return { ...converted, dimension: "any", projection_scene: null };
  return converted;
}

function convertFormat(raw: unknown): ClipEffect {
  const old = raw as Record<string, unknown>;
  const effect = (
    id: string,
    dimension: Dimension,
    params: Record<string, unknown>,
    projection_scene: string | null = null,
  ): EffectClipEffect => ({ kind: "effect", effect: id, dimension, params, projection_scene });

  switch (old.kind) {
    case "effect": {
      const current = old as unknown as EffectClipEffect;
      if (current.effect === "twinkle" && current.dimension === "2d")
        return newTwinkle(current.params);
      const merged = MERGED[current.effect];
      return merged ? { ...current, effect: merged } : current;
    }
    case "imported":
      return old as unknown as ImportedClipEffect;
    case "effect2d":
    case "effect3d": {
      const name = old.effect as string;
      if (name === "twinkle") return newTwinkle(old.params as Record<string, unknown>);
      return effect(
        RENAMED[name] ?? name,
        old.kind === "effect2d" ? "2d" : "3d",
        old.params as Record<string, unknown>,
        old.kind === "effect2d" ? ((old.projection_scene as string | null) ?? null) : null,
      );
    }
  }
  if ("solid" in old) return effect("solid", "any", { color: old.solid });
  if ("chase" in old) return effect("chase", "1d", { ...(old.chase as object) });
  if ("pattern" in old) return effect("pattern", "1d", { pattern: old.pattern, moving: false });
  if ("moving_pattern" in old)
    return effect("pattern", "1d", { pattern: old.moving_pattern, moving: true });
  const custom = old.custom_pattern ?? old.custom_moving_pattern;
  return effect("pattern", "1d", {
    pattern: "spectral",
    moving: "custom_moving_pattern" in old,
    custom,
  });
}

/**
 * Many effects had a speed that only multiplied time, which is what the clip's speed does.
 * Before version 3 both were saved, and now only the clip's is. Multiplying them together
 * gives exactly the same frames when either was 1.
 */
function foldSpeed(clip: Clip) {
  const effect = clip.effect;
  if (isImported(effect) || typeof effect.params.speed !== "number") return;
  const variant = findEffect(effect.effect)?.variants[effect.dimension];
  if (!variant || "speed" in variant.defaults()) return;
  clip.speed *= effect.params.speed;
  delete effect.params.speed;
}

export interface Clip {
  id: string;
  start_frame: number;
  length_frames: number;
  effect: ClipEffect;
  speed: number;
  /** Over its first frames, it's shown a bit at a time over what's below */
  transition_in?: Transition;
  /** Over its last frames, it goes a bit at a time to show what's below */
  transition_out?: Transition;
}

/**
 * What a `Layer` paints onto: a whole model, a `Group` (whose members
 * may themselves be whole models or submodels), or a specific `Submodel` of
 * one model. `projection_mode` only ever meant anything for a group target
 * (`"per_model"`, the default when unset, evaluates each member
 * independently; `"group"` evaluates the shared clip once across the
 * group's combined extent and slices it back out per member) so it lives
 * only on the `"group"` variant here, rather than being an
 * always-present-but-sometimes-ignored field on every target kind.
 */
export type LayerTarget =
  | { type: "all" }
  | { type: "model"; model_id: string }
  | { type: "group"; group_id: string; projection_mode?: "per_model" | "group" }
  | { type: "submodel"; model_id: string; submodel_id: string };

/**
 * One entry in a project's flat, ordered `layers` list. There is no `Track`
 * grouping layers by target - every layer carries its own `target` and its
 * position in `SequenceProject.layers` *is* its composite order (later
 * layers paint on top of earlier ones wherever their targets' nodes
 * overlap), the same convention layers within the old per-track list used.
 */
export interface Layer {
  id: string;
  target: LayerTarget;
  blend_mode: BlendMode;
  /** 0-100 */
  opacity: number;
  clips: Clip[];
}

/**
 * A single placed audio clip on the project's one, non-overlapping audio
 * lane: `file` played starting `source_offset_seconds` into itself, placed
 * at `start_frame` on the timeline for `length_frames`. No `speed` - audio
 * playback is always 1x (see docs/internals/SequenceEditor.md).
 */
export interface AudioClip {
  id: string;
  file: string;
  start_frame: number;
  length_frames: number;
  source_offset_seconds: number;
}

export interface SequenceProject {
  version: number;
  name: string;
  step_time_ms: number;
  duration_frames: number;
  audio_clips: AudioClip[];
  /** The words of the song, for faces to sing: see docs/internals/LipSync.md */
  lyrics: LyricsTrack[];
  layers: Layer[];
  /** Where chapters start: see `chapters.ts`. Projects from before them have none. */
  markers?: Marker[];
  /** What it was as it was last saved: see `projectFingerprint.ts` */
  fingerprint?: string;
}

/** The active clip in a layer at the given frame, if any. */
export function activeClip(layer: Layer, frame: number): Clip | undefined {
  return layer.clips.find(
    (c) => frame >= c.start_frame && frame < c.start_frame + c.length_frames,
  );
}

/** The audio clip covering the given frame, if any. */
export function activeAudioClip(
  project: SequenceProject,
  frame: number,
): AudioClip | undefined {
  return project.audio_clips.find(
    (c) => frame >= c.start_frame && frame < c.start_frame + c.length_frames,
  );
}

/**
 * The number of frames the timeline should span: at least `duration_frames`,
 * extended to cover any clip - visual or audio - that runs past it (e.g.
 * right after adding a clip to a freshly-created, still-zero-length
 * project).
 */
export function totalFrames(project: SequenceProject): number {
  return Math.max(
    1,
    project.duration_frames,
    ...project.layers.flatMap((l) => l.clips.map((c) => c.start_frame + c.length_frames)),
    ...project.audio_clips.map((c) => c.start_frame + c.length_frames),
    ...project.lyrics.map(lyricsEnd),
  );
}

/**
 * Normalizes a freshly-loaded project document into the current shape - in
 * particular, best-effort-converts a legacy single `audio_track: string`
 * field (no `audio_clips`) into one clip spanning the whole file from frame
 * 0, and converts clips' effects with `convertEffect`. Nothing writes the old shapes
 * back out.
 */
export function normalizeProject(raw: unknown): SequenceProject {
  const value = raw as Record<string, unknown>;
  const project = value as unknown as SequenceProject;

  if (!Array.isArray(project.audio_clips)) {
    const legacyTrack = typeof value.audio_track === "string" ? value.audio_track : undefined;
    project.audio_clips = legacyTrack
      ? [
          {
            id: newId(),
            file: legacyTrack,
            start_frame: 0,
            length_frames:
              typeof value.duration_frames === "number" && value.duration_frames > 0
                ? value.duration_frames
                : 1,
            source_offset_seconds: 0,
          },
        ]
      : [];
  }

  // Projects from before lip sync
  if (!Array.isArray(project.lyrics)) project.lyrics = [];

  for (const layer of project.layers ?? []) {
    for (const clip of layer.clips) {
      clip.effect = convertEffect(clip.effect);
      foldSpeed(clip);
    }
  }
  project.version = PROJECT_VERSION;

  return project;
}

/** New projects' frame rate: 40 frames a second */
export const DEFAULT_STEP_TIME_MS = 25;

/** The frame rates a project can be, as milliseconds a frame. Sequences store a whole
 * number of milliseconds, so these are the common ones that are. */
export const FRAME_RATES = [
  { stepTimeMs: 50, label: "20 fps" },
  { stepTimeMs: 40, label: "25 fps" },
  { stepTimeMs: 25, label: "40 fps" },
  { stepTimeMs: 20, label: "50 fps" },
];

/** Effects that move on a light each frame, rather than with time */
const BY_FRAME = new Set(["chase", "pattern"]);

/**
 * The project at another frame rate, with everything at the same times. Clips start and
 * end on the nearest frame, so ones that touched still do.
 */
export function changeFrameRate(project: SequenceProject, stepTimeMs: number): SequenceProject {
  const ratio = project.step_time_ms / stepTimeMs;
  const at = (frame: number) => Math.round(frame * ratio);
  const moved = <T extends { start_frame: number; length_frames: number }>(clip: T): T => {
    const start = at(clip.start_frame);
    const end = at(clip.start_frame + clip.length_frames);
    return { ...clip, start_frame: start, length_frames: Math.max(1, end - start) };
  };
  return {
    ...project,
    step_time_ms: stepTimeMs,
    duration_frames: at(project.duration_frames),
    audio_clips: project.audio_clips.map(moved),
    lyrics: project.lyrics.map((track) => retimeTrack(track, at)),
    markers: project.markers?.map((m) => ({ ...m, frame: at(m.frame) })),
    layers: project.layers.map((layer) => ({
      ...layer,
      clips: layer.clips.map((clip) => {
        const byFrame = clip.effect.kind === "effect" && BY_FRAME.has(clip.effect.effect);
        const retimed = rescaleTransitions(moved(clip), ratio);
        return { ...retimed, speed: byFrame ? clip.speed / ratio : clip.speed };
      }),
    })),
  };
}
