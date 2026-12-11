import type { Sequence } from "#lib/client/index.js";
import type {
  BarsParams,
  BeatStrobeParams,
  ExplosionParams,
  FireParams,
  FireworksParams,
  LightningParams,
  MeteorsParams,
  PlasmaParams,
  PuddlesParams,
  RainParams,
  RipplesParams,
  SpectrumWashParams,
  SpiralParams,
  TwinkleParams,
  VuBarsParams,
} from "#lib/effects2d.js";
import type {
  Orbit3DParams,
  Rain3DParams,
  Shockwave3DParams,
  VolumetricNoiseParams,
} from "#lib/effects3d.js";

import { newId } from "#lib/utils.js";

export type BlendMode = "normal" | "screen" | "darken" | "lighten" | "multiply" | "add";

/** A 2D-effect clip's configuration - a discriminated union keyed on `effect`. */
export type Effect2DClipEffect =
  | { kind: "effect2d"; effect: "rain"; projection_scene: string | null; params: RainParams }
  | {
      kind: "effect2d";
      effect: "puddles";
      projection_scene: string | null;
      params: PuddlesParams;
    }
  | { kind: "effect2d"; effect: "fire"; projection_scene: string | null; params: FireParams }
  | {
      kind: "effect2d";
      effect: "explosion";
      projection_scene: string | null;
      params: ExplosionParams;
    }
  | {
      kind: "effect2d";
      effect: "plasma";
      projection_scene: string | null;
      params: PlasmaParams;
    }
  | {
      kind: "effect2d";
      effect: "ripples";
      projection_scene: string | null;
      params: RipplesParams;
    }
  | {
      kind: "effect2d";
      effect: "twinkle";
      projection_scene: string | null;
      params: TwinkleParams;
    }
  | {
      kind: "effect2d";
      effect: "spiral";
      projection_scene: string | null;
      params: SpiralParams;
    }
  | { kind: "effect2d"; effect: "bars"; projection_scene: string | null; params: BarsParams }
  | {
      kind: "effect2d";
      effect: "meteors";
      projection_scene: string | null;
      params: MeteorsParams;
    }
  | {
      kind: "effect2d";
      effect: "vu_bars";
      projection_scene: string | null;
      params: VuBarsParams;
    }
  | {
      kind: "effect2d";
      effect: "beat_strobe";
      projection_scene: string | null;
      params: BeatStrobeParams;
    }
  | {
      kind: "effect2d";
      effect: "spectrum_wash";
      projection_scene: string | null;
      params: SpectrumWashParams;
    }
  | {
      kind: "effect2d";
      effect: "fireworks";
      projection_scene: string | null;
      params: FireworksParams;
    }
  | {
      kind: "effect2d";
      effect: "lightning";
      projection_scene: string | null;
      params: LightningParams;
    };

/**
 * A 3D-effect clip's configuration - like {@link Effect2DClipEffect} but
 * sampling a node's real `(x,y,z)` world position directly (see
 * `#lib/effects3d.ts`) instead of a camera-projected `u,v`, so there's no
 * `projection_scene` to choose - these effects look the same from every
 * camera angle by construction.
 */
export type Effect3DClipEffect =
  | { kind: "effect3d"; effect: "rain3d"; params: Rain3DParams }
  | { kind: "effect3d"; effect: "shockwave3d"; params: Shockwave3DParams }
  | { kind: "effect3d"; effect: "orbit3d"; params: Orbit3DParams }
  | { kind: "effect3d"; effect: "volumetric_noise"; params: VolumetricNoiseParams };

/** Frames of another sequence, such as one imported from xLights. Each light shows
 * what it did in that sequence. */
export interface ImportedClipEffect {
  kind: "imported";
  sequence: string;
  /** How far into the sequence the clip starts */
  offset_ms: number;
}

/** Either the existing 1D `Sequence` effect vocabulary, a 2D effect, a 3D effect, or
 * frames from another sequence. */
export type ClipEffect =
  Sequence | Effect2DClipEffect | Effect3DClipEffect | ImportedClipEffect;

/** What each effect is called in the UI */
export const EFFECT_2D_NAMES: Record<Effect2DClipEffect["effect"], string> = {
  rain: "Rain",
  puddles: "Puddles",
  fire: "Fire",
  explosion: "Explosion",
  plasma: "Plasma",
  ripples: "Ripples",
  twinkle: "Twinkle",
  spiral: "Spiral",
  bars: "Bars / Curtain Wipe",
  meteors: "Meteors",
  vu_bars: "VU / Spectrum Bars",
  beat_strobe: "Beat Strobe",
  spectrum_wash: "Spectrum Wash",
  fireworks: "Fireworks",
  lightning: "Lightning",
};

export const EFFECT_3D_NAMES: Record<Effect3DClipEffect["effect"], string> = {
  rain3d: "Rain / Snow (3D)",
  shockwave3d: "Shockwave (3D)",
  orbit3d: "Orbit",
  volumetric_noise: "Volumetric Noise",
};

export function effectName(effect: ClipEffect): string {
  if (isImported(effect)) return effect.sequence;
  if (isEffect2D(effect)) return EFFECT_2D_NAMES[effect.effect];
  if (isEffect3D(effect)) return EFFECT_3D_NAMES[effect.effect];
  if ("solid" in effect) return "Solid";
  if ("chase" in effect) return "Chase";
  if ("pattern" in effect) return `Pattern: ${effect.pattern}`;
  if ("moving_pattern" in effect) return `Moving: ${effect.moving_pattern}`;
  return "custom_pattern" in effect ? "Custom Pattern" : "Custom Moving Pattern";
}

export function isEffect2D(effect: ClipEffect): effect is Effect2DClipEffect {
  return "kind" in effect && effect.kind === "effect2d";
}

export function isEffect3D(effect: ClipEffect): effect is Effect3DClipEffect {
  return "kind" in effect && effect.kind === "effect3d";
}

export function isImported(effect: ClipEffect): effect is ImportedClipEffect {
  return "kind" in effect && effect.kind === "imported";
}

export interface Clip {
  id: string;
  start_frame: number;
  length_frames: number;
  effect: ClipEffect;
  speed: number;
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
 * playback is always 1x (see docs/AudioClips.md).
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
  layers: Layer[];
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
  );
}

/**
 * Normalizes a freshly-loaded project document into the current shape - in
 * particular, best-effort-converts a legacy single `audio_track: string`
 * field (no `audio_clips`) into one clip spanning the whole file from frame
 * 0. This is load-time tolerance for old files, not a migration: nothing
 * writes the old shape back out, and nothing here needs to keep working
 * once every saved project has been re-saved through the new shape.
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

  return project;
}
