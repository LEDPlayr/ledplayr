/**
 * Every effect, described once: its name, group, the dimensions it runs in, and for each
 * of those its settings and how it's drawn. The picker, the clip form and the compositor
 * all work from this list. See docs/internals/SequenceEditor.md.
 */
import type { AudioEnvelope } from "#lib/audioEnvelope.js";
import type { Color, Pattern, Scene } from "#lib/client/index.js";
import type {
  Axis,
  DripParams,
  Explosion3DParams,
  Fireworks3DParams,
  LevelMeter1DParams,
  Meteors1DParams,
  Meteors3DParams,
  Stripes1DParams,
  Stripes2DParams,
  Stripes3DParams,
} from "#lib/directionEffects.js";
import type { BandEnergy, Palette } from "#lib/effects2d.js";
import type { Shockwave3DParams } from "#lib/effects3d.js";
import type { FaceParams } from "#lib/faceEffect.js";
import type { DisplayNode } from "#lib/layout.js";
import type {
  BeatSparkleParams,
  FadeParams,
  Light,
  RandomColoursParams,
  SparkleParams,
  StrobeParams,
  TwinkleParams,
} from "#lib/lightEffects.js";
import type { LyricsTrack } from "#lib/lipSync.js";
import type { PictureParams } from "#lib/pictureEffect.js";

import { secondsSinceLastBeat } from "#lib/audioEnvelope.js";
import {
  acrossBox,
  drips,
  explosion3d,
  fireworks3d,
  levelMeter1d,
  meteors1d,
  meteors3d,
  middleOf,
  onStrands,
  stripes1d,
  stripes2d,
  stripes3d,
} from "#lib/directionEffects.js";
import {
  bars,
  barsAt,
  DEFAULT_FIRE_PALETTE,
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
  vuBars,
} from "#lib/effects2d.js";
import { orbit3d, rain3d, shockwave3d, volumetricNoise } from "#lib/effects3d.js";
import { drawFace } from "#lib/faceEffect.js";
import {
  beatFlash,
  beatSparkle,
  cyclicLookup,
  fade,
  fadeBetween,
  randomColours,
  sparkle,
  strobe,
  twinkle,
} from "#lib/lightEffects.js";
import { drawPicture, loadedPicture } from "#lib/pictureEffect.js";
import { projectNodes, projectShape } from "#lib/projection.js";
import { rotate } from "#lib/utils.js";

/**
 * Where an effect runs: on each light by itself, along the wire, across what a camera
 * sees, or through the space the lights are in.
 */
export type Dimension = "any" | "1d" | "2d" | "3d";

export const DIMENSIONS: Dimension[] = ["any", "1d", "2d", "3d"];

/** Shown where a dimension is chosen */
export const DIMENSION_NAMES: Record<Dimension, string> = {
  any: "Each light",
  "1d": "Along the wire",
  "2d": "Across the view",
  "3d": "Through the space",
};

/** Shown in the list of effects */
export const DIMENSION_LABELS: Record<Dimension, string> = {
  any: "any",
  "1d": "1D",
  "2d": "2D",
  "3d": "3D",
};

const GROUPS = ["Basic", "Movement", "Nature", "Music", "Celebration", "Pictures"] as const;
export type EffectGroup = (typeof GROUPS)[number];

/** One thing the user can change. `key` is a path into the params, like `origin.x`. */
export type Setting =
  /** `optional` colours can be clear, to show what's below */
  | { kind: "color"; key: string; label: string; optional?: boolean }
  | {
      kind: "number";
      key: string;
      label: string;
      min?: number;
      max?: number;
      step?: number;
      /** Hidden while this toggle is on */
      unless?: string;
    }
  | {
      kind: "choice";
      key: string;
      label: string;
      options: { value: string | number; label: string }[];
    }
  | { kind: "toggle"; key: string; label: string }
  | { kind: "palette"; key: string }
  /** Colours used one after another, as a palette whose positions don't matter */
  | { kind: "colors"; key: string }
  | { kind: "pattern"; key: string }
  /** One of the pictures on the Pictures page, by name */
  | { kind: "picture"; key: string; label: string }
  /** One of the project's lyrics tracks, by its id */
  | { kind: "lyrics"; key: string; label: string };

/** What an effect is drawn from, besides its settings */
interface DrawContext {
  /** Seconds since the clip started, at the clip's speed */
  t: number;
  /** Frames since the clip started, at the clip's speed */
  step: number;
  frame: number;
  stepTimeMs: number;
  /** The camera a 2D effect is seen through, or `null` for top-down */
  scene: Scene | null;
  /** Seen straight on instead of through `scene` */
  straightOn: boolean;
  audio: AudioEnvelope;
  /** Gradients from the server, keyed by `${pattern}@${count}` */
  patterns: Record<string, Color[]>;
  /** Different for each clip, for effects that are random */
  seed: number;
  /** 0 at the clip's first frame, to 1 at its last */
  progress: number;
  /** Frames since the clip started, whatever its speed */
  sinceStart: number;
  /** The project's lyrics, for faces to sing */
  lyrics: LyricsTrack[];
}

/** How an effect runs in one dimension */
interface Variant<P = Params> {
  defaults: () => P;
  settings: Setting[];
  /** A colour for each of `nodes` */
  draw: (params: P, nodes: DisplayNode[], context: DrawContext) => Light[];
}

// Effects' settings are checked by their own types where they're defined, and stored
// loosely in clips
type Params = Record<string, unknown>;

export interface EffectDefinition {
  id: string;
  name: string;
  group: EffectGroup;
  /**
   * Settings, besides colours, palettes and speed, that mean the same in each dimension,
   * so they're kept when it changes
   */
  shared?: string[];
  /** The dimension it starts in, if not the first */
  preferred?: Dimension;
  /** In 2D, it starts seen straight on, rather than top-down */
  straightOn?: boolean;
  /** In the order they're offered */
  variants: Partial<Record<Dimension, Variant>>;
}

export function dimensionsOf(effect: EffectDefinition): Dimension[] {
  return DIMENSIONS.filter((d) => effect.variants[d]);
}

const OFF: Color = { r: 0, g: 0, b: 0 };
const RED: Color = { r: 255, g: 0, b: 0 };

/** Draws each light from where a camera sees it */
function across<P>(
  prepare: (params: P, context: DrawContext) => (u: number, v: number) => Light,
): Variant<P>["draw"] {
  return (params, nodes, context) => {
    const at = prepare(params, context);
    return projectNodes(context.scene, nodes, context.straightOn).map(({ u, v }) => at(u, v));
  };
}

/** Draws each light from where it really is */
function through<P>(
  at: (x: number, y: number, z: number, t: number, params: P) => Color,
): Variant<P>["draw"] {
  return (params, nodes, { t }) => nodes.map((n) => at(n.x, n.y, n.z, t, params));
}

function energyAt({ audio, frame }: DrawContext): BandEnergy {
  const f = Math.max(0, Math.min(audio.frameCount - 1, frame));
  return { bass: audio.bass[f] ?? 0, mid: audio.mid[f] ?? 0, treble: audio.treble[f] ?? 0 };
}

/** Seconds since the last beat in the clip, up to `within` seconds ago, or `Infinity` */
function sinceBeat({ audio, frame, stepTimeMs, sinceStart }: DrawContext, within: number) {
  if (audio.frameCount === 0) return Infinity;
  const f = Math.max(0, Math.min(audio.frameCount - 1, frame));
  const lookback = Math.min(sinceStart, Math.ceil((within * 1000) / stepTimeMs));
  return secondsSinceLastBeat(audio, f, stepTimeMs, lookback);
}

const color = (key = "color", label = "Color"): Setting => ({ kind: "color", key, label });
const background = color("background", "Background");
const clearBackground: Setting = {
  kind: "color",
  key: "background",
  label: "Background",
  optional: true,
};
const density = (label: string): Setting => ({
  kind: "number",
  key: "density",
  label,
  min: 0,
  max: 1,
  step: 0.05,
});
const WHITE: Color = { r: 255, g: 255, b: 255 };
const FESTIVE: Palette = [
  { color: { r: 255, g: 0, b: 0 } },
  { color: { r: 0, g: 255, b: 0 } },
  { color: { r: 0, g: 0, b: 255 } },
  { color: { r: 255, g: 170, b: 0 } },
];
const RAINBOW: Palette = [
  { color: { r: 255, g: 0, b: 0 } },
  { color: { r: 255, g: 255, b: 0 } },
  { color: { r: 0, g: 255, b: 0 } },
  { color: { r: 0, g: 255, b: 255 } },
  { color: { r: 0, g: 0, b: 255 } },
  { color: { r: 255, g: 0, b: 255 } },
];

const colors: Setting = { kind: "colors", key: "colors" };
/** Stripes move a stripe a second, at the clip's speed */
const movement = (forward: string): Setting => ({
  kind: "choice",
  key: "movement",
  label: "Moving",
  options: [
    { value: 1, label: forward },
    { value: -1, label: "Back" },
    { value: 0, label: "Still" },
  ],
});

/** Each light by itself, from the clip, the light and the time */
function eachLight<P>(
  at: (seed: number, light: number, t: number, params: P) => Light,
): Variant<P>["draw"] {
  return (params, nodes, { seed, t }) => nodes.map((n) => at(seed, n.node, t, params));
}

interface ColourWashParams {
  palette: Palette;
  /** Seconds to go once through the palette, or 0 to stay still */
  period: number;
}
const washAt = (p: ColourWashParams, t: number, offset: number) =>
  cyclicLookup(p.palette, (p.period > 0 ? t / p.period : 0) + offset);
const period: Setting = {
  kind: "number",
  key: "period",
  label: "Seconds per Cycle",
  min: 0,
  step: 0.5,
};
/** Only for effects where it means more than how fast time passes, which the clip's speed
 * does for every effect */
const speedSetting = (label: string): Setting => ({
  kind: "number",
  key: "speed",
  label,
  min: 0,
  step: 0.1,
});
const palette: Setting = { kind: "palette", key: "palette" };

const FIREWORKS: Palette = [
  { color: { r: 255, g: 60, b: 60 } },
  { color: { r: 255, g: 220, b: 80 } },
  { color: { r: 120, g: 180, b: 255 } },
];

const width = (label: string): Setting => ({
  kind: "number",
  key: "width",
  label,
  min: 0.01,
  max: 1,
  step: 0.01,
});
const spawnInterval = (min: number, step: number): Setting => ({
  kind: "number",
  key: "spawnInterval",
  label: "Spawn Interval (s)",
  min,
  step,
});
const fireworksSettings: Setting[] = [
  spawnInterval(0.1, 0.1),
  { kind: "number", key: "particleCount", label: "Particles per Burst", min: 1, step: 1 },
  { kind: "number", key: "gravity", label: "Gravity", min: 0, step: 0.05 },
  { kind: "number", key: "trailDuration", label: "Trail Duration (s)", min: 0.05, step: 0.05 },
  width("Trail Width"),
  speedSetting("Travel Speed"),
  palette,
];
const axis = (label: string): Setting => ({
  kind: "choice",
  key: "axis",
  label,
  options: [
    { value: "x", label: "X" },
    { value: "y", label: "Y" },
    { value: "z", label: "Z" },
  ],
});
const point = (key: string, label: string, unless?: string): Setting[] =>
  (["x", "y", "z"] as const).map((c) => ({
    kind: "number",
    key: `${key}.${c}`,
    label: `${label} ${c.toUpperCase()} (m)`,
    step: 0.1,
    unless,
  }));

function variant<P>(v: Variant<P>): Variant {
  return v as unknown as Variant;
}

/**
 * For effects whose speed only ever multiplied time. The clip's speed does that now, so
 * they're drawn with a speed of 1. See `foldSpeed`.
 */
function clipSpeed<P>(v: {
  defaults: () => P;
  settings: Setting[];
  draw: Variant<P & { speed: number }>["draw"];
}): Variant {
  return variant<P>({
    ...v,
    draw: (p, nodes, context) => v.draw({ ...p, speed: 1 }, nodes, context),
  });
}

export interface PatternParams {
  pattern: Pattern;
  /** Moves along the wire, rather than staying still */
  moving: boolean;
  /** Colours to use instead of `pattern`, from projects that had them */
  custom?: Color[];
}

export const EFFECTS: EffectDefinition[] = [
  {
    id: "solid",
    name: "Solid",
    group: "Basic",
    variants: {
      any: variant<{ color: Color }>({
        defaults: () => ({ color: RED }),
        settings: [color()],
        draw: (p, nodes) => nodes.map(() => p.color),
      }),
    },
  },
  {
    id: "twinkle",
    name: "Twinkle",
    group: "Basic",
    variants: {
      any: variant<TwinkleParams>({
        defaults: () => ({
          palette: FESTIVE,
          background: null,
          density: 0.3,
          duration: 1,
          rise: 0.5,
        }),
        settings: [
          clearBackground,
          density("Twinkling at Once"),
          {
            kind: "number",
            key: "duration",
            label: "Longest Twinkle (s)",
            min: 0.05,
            step: 0.1,
          },
          { kind: "number", key: "rise", label: "Fading In (0-1)", min: 0, max: 1, step: 0.05 },
          palette,
        ],
        draw: eachLight(twinkle),
      }),
    },
  },
  {
    id: "sparkle",
    name: "Sparkle",
    group: "Basic",
    variants: {
      any: variant<SparkleParams>({
        defaults: () => ({ color: WHITE, background: null, density: 0.1, rate: 10 }),
        settings: [
          color(),
          clearBackground,
          density("On at Once"),
          { kind: "number", key: "rate", label: "Changes per Second", min: 0.1, step: 1 },
        ],
        draw: eachLight(sparkle),
      }),
    },
  },
  {
    id: "strobe",
    name: "Strobe",
    group: "Basic",
    variants: {
      any: variant<StrobeParams>({
        defaults: () => ({ color: WHITE, background: null, rate: 8, duty: 0.5 }),
        settings: [
          color(),
          clearBackground,
          { kind: "number", key: "rate", label: "Flashes per Second", min: 0.1, step: 1 },
          { kind: "number", key: "duty", label: "On for (0-1)", min: 0, max: 1, step: 0.05 },
        ],
        draw: (p, nodes, { t }) => {
          const light = strobe(t, p);
          return nodes.map(() => light);
        },
      }),
    },
  },
  {
    id: "fade",
    name: "Fade",
    group: "Basic",
    variants: {
      any: variant<FadeParams>({
        defaults: () => ({ from: null, to: WHITE }),
        settings: [
          { kind: "color", key: "from", label: "From", optional: true },
          { kind: "color", key: "to", label: "To", optional: true },
        ],
        draw: (p, nodes, { progress }) => {
          const light = fadeBetween(progress, p);
          return nodes.map(() => light);
        },
      }),
    },
  },
  {
    id: "colour_wash",
    name: "Colour Wash",
    group: "Basic",
    shared: ["period"],
    variants: {
      any: variant<ColourWashParams>({
        defaults: () => ({ palette: RAINBOW, period: 4 }),
        settings: [period, palette],
        draw: (p, nodes, { t }) => {
          const light = washAt(p, t, 0);
          return nodes.map(() => light);
        },
      }),
      "1d": variant<ColourWashParams & { spread: number }>({
        defaults: () => ({ palette: RAINBOW, period: 4, spread: 1 }),
        settings: [
          period,
          { kind: "number", key: "spread", label: "Cycles Along the Wire", step: 0.5 },
          palette,
        ],
        draw: (p, nodes, { t }) =>
          nodes.map((_, i) => washAt(p, t, -(i / nodes.length) * p.spread)),
      }),
      "2d": variant<ColourWashParams & { spread: number; axis: "u" | "v" }>({
        defaults: () => ({ palette: RAINBOW, period: 4, spread: 1, axis: "u" }),
        settings: [
          period,
          {
            kind: "choice",
            key: "axis",
            label: "Across",
            options: [
              { value: "u", label: "Horizontally" },
              { value: "v", label: "Vertically" },
            ],
          },
          { kind: "number", key: "spread", label: "Cycles Across the View", step: 0.5 },
          palette,
        ],
        draw: across(
          (p, { t }) =>
            (u, v) =>
              washAt(p, t, -(p.axis === "u" ? u : v) * p.spread),
        ),
      }),
      "3d": variant<ColourWashParams & { size: number; axis: "x" | "y" | "z" }>({
        defaults: () => ({ palette: RAINBOW, period: 4, size: 5, axis: "x" }),
        settings: [
          period,
          axis("Along Axis"),
          { kind: "number", key: "size", label: "Metres per Cycle", min: 0.1, step: 0.5 },
          palette,
        ],
        draw: (p, nodes, { t }) =>
          nodes.map((n) => washAt(p, t, -n[p.axis] / Math.max(p.size, 1e-3))),
      }),
    },
  },
  {
    id: "random_colours",
    name: "Random Colours",
    group: "Basic",
    variants: {
      any: variant<RandomColoursParams>({
        defaults: () => ({ palette: FESTIVE, interval: 1, blend: 0.3 }),
        settings: [
          {
            kind: "number",
            key: "interval",
            label: "Seconds Between Changes",
            min: 0.05,
            step: 0.1,
          },
          {
            kind: "number",
            key: "blend",
            label: "Fading (0-1)",
            min: 0,
            max: 1,
            step: 0.05,
          },
          palette,
        ],
        draw: eachLight(randomColours),
      }),
    },
  },
  {
    id: "chase",
    name: "Chase",
    group: "Movement",
    variants: {
      "1d": variant<{ color: Color; width: number }>({
        defaults: () => ({ color: RED, width: 1 }),
        settings: [color(), { kind: "number", key: "width", label: "Width", min: 1 }],
        draw: (p, nodes, { step }) => {
          const data: Color[] = Array(nodes.length).fill(OFF);
          const lit = Math.min(p.width, nodes.length);
          for (let i = 0; i < lit; i++) data[i] = p.color;
          return rotate(data, step);
        },
      }),
    },
  },
  {
    id: "pattern",
    name: "Pattern",
    group: "Movement",
    variants: {
      "1d": variant<PatternParams>({
        defaults: () => ({ pattern: "spectral", moving: false }),
        settings: [
          { kind: "pattern", key: "pattern" },
          { kind: "toggle", key: "moving", label: "Move along the wire" },
        ],
        draw: (p, nodes, { step, patterns }) => {
          const colors = p.custom ?? patterns[`${p.pattern}@${nodes.length}`];
          if (!colors || colors.length !== nodes.length) return nodes.map(() => OFF);
          return p.moving ? rotate(colors, step) : colors;
        },
      }),
    },
  },
  {
    id: "stripes",
    name: "Stripes",
    group: "Movement",
    shared: ["colors", "movement"],
    variants: {
      "1d": variant<Stripes1DParams>({
        defaults: () => ({ colors: FESTIVE, width: 5, movement: 1, mirror: false }),
        settings: [
          { kind: "number", key: "width", label: "Lights per Stripe", min: 1, step: 1 },
          movement("Forward, along the wire"),
          { kind: "toggle", key: "mirror", label: "Mirror from the middle" },
          colors,
        ],
        draw: (p, nodes, { t }) => stripes1d(nodes.length, t, p),
      }),
      "2d": variant<Stripes2DParams>({
        defaults: () => ({ colors: FESTIVE, width: 0.1, angle: 0, movement: 1 }),
        settings: [
          {
            kind: "number",
            key: "width",
            label: "Stripe Width (0-1)",
            min: 0.01,
            max: 1,
            step: 0.01,
          },
          { kind: "number", key: "angle", label: "Angle (degrees)", step: 15 },
          movement("Forward"),
          colors,
        ],
        draw: across(
          (p, { t }) =>
            (u, v) =>
              stripes2d(u, v, t, p),
        ),
      }),
      "3d": variant<Stripes3DParams>({
        defaults: () => ({ colors: FESTIVE, axis: "y", repeats: 1, twist: 1, movement: 1 }),
        settings: [
          axis("Around Axis"),
          { kind: "number", key: "repeats", label: "Times Round", min: 1, step: 1 },
          { kind: "number", key: "twist", label: "Turns per Metre", step: 0.25 },
          movement("Round"),
          colors,
        ],
        draw: (p, nodes, { t }) => stripes3d(nodes, t, p),
      }),
    },
  },
  {
    id: "bars",
    name: "Bars",
    group: "Movement",
    preferred: "2d",
    shared: ["count", "softness", "direction"],
    variants: {
      "2d": clipSpeed({
        defaults: () => ({
          color: RED,
          background: OFF,
          axis: "u" as const,
          count: 4,
          softness: 0.05,
          direction: 1 as const,
        }),
        settings: [
          color(),
          background,
          {
            kind: "choice",
            key: "axis",
            label: "Axis",
            options: [
              { value: "u", label: "Horizontal" },
              { value: "v", label: "Vertical" },
            ],
          },
          { kind: "number", key: "count", label: "Bar Count", min: 1, step: 1 },
          {
            kind: "number",
            key: "softness",
            label: "Edge Softness",
            min: 0,
            max: 0.5,
            step: 0.01,
          },
          {
            kind: "choice",
            key: "direction",
            label: "Direction",
            options: [
              { value: 1, label: "Forward" },
              { value: -1, label: "Reverse" },
            ],
          },
        ],
        draw: across(
          (p, { t }) =>
            (u, v) =>
              bars(u, v, t, p),
        ),
      }),
      "1d": clipSpeed({
        defaults: () => ({
          color: RED,
          background: OFF,
          count: 4,
          softness: 0.05,
          direction: 1 as const,
        }),
        settings: [
          color(),
          background,
          { kind: "number", key: "count", label: "Bar Count", min: 1, step: 1 },
          {
            kind: "number",
            key: "softness",
            label: "Edge Softness",
            min: 0,
            max: 0.5,
            step: 0.01,
          },
          {
            kind: "choice",
            key: "direction",
            label: "Direction",
            options: [
              { value: 1, label: "Forward" },
              { value: -1, label: "Reverse" },
            ],
          },
        ],
        draw: (p, nodes, { t }) =>
          nodes.map((_, i) => barsAt(nodes.length > 1 ? i / (nodes.length - 1) : 0, t, p)),
      }),
      "3d": clipSpeed({
        defaults: () => ({
          color: RED,
          background: OFF,
          axis: "y" as Axis,
          count: 4,
          softness: 0.05,
          direction: 1 as const,
        }),
        settings: [
          axis("Along Axis"),
          color(),
          background,
          { kind: "number", key: "count", label: "Bar Count", min: 1, step: 1 },
          {
            kind: "number",
            key: "softness",
            label: "Edge Softness",
            min: 0,
            max: 0.5,
            step: 0.01,
          },
          {
            kind: "choice",
            key: "direction",
            label: "Direction",
            options: [
              { value: 1, label: "Forward" },
              { value: -1, label: "Reverse" },
            ],
          },
        ],
        draw: (p, nodes, { t }) => acrossBox(nodes, p.axis).map((at) => barsAt(at, t, p)),
      }),
    },
  },
  {
    id: "meteors",
    name: "Meteors",
    group: "Movement",
    preferred: "2d",
    shared: ["spawnInterval", "trailDuration", "width"],
    variants: {
      "2d": variant({
        defaults: () => ({
          color: RED,
          background: OFF,
          spawnInterval: 0.6,
          direction: { u: 0, v: 1 },
          speed: 1,
          trailDuration: 0.4,
          width: 0.1,
          seed: 1,
        }),
        settings: [
          color(),
          background,
          spawnInterval(0.05, 0.05),
          { kind: "number", key: "direction.u", label: "Direction U", step: 0.1 },
          { kind: "number", key: "direction.v", label: "Direction V", step: 0.1 },
          {
            kind: "number",
            key: "trailDuration",
            label: "Trail Duration (s)",
            min: 0.05,
            step: 0.05,
          },
          width("Trail Width"),
          speedSetting("Travel Speed"),
        ],
        draw: across(
          (p, { t }) =>
            (u, v) =>
              meteors(u, v, t, p),
        ),
      }),
      "1d": variant<Meteors1DParams>({
        defaults: () => ({
          color: RED,
          background: OFF,
          spawnInterval: 0.6,
          speed: 1,
          trailDuration: 0.4,
          width: 0.1,
          seed: 1,
          reverse: false,
        }),
        settings: [
          color(),
          background,
          spawnInterval(0.05, 0.05),
          {
            kind: "number",
            key: "trailDuration",
            label: "Trail Duration (s)",
            min: 0.05,
            step: 0.05,
          },
          width("Trail Width"),
          speedSetting("Travel Speed"),
          { kind: "toggle", key: "reverse", label: "Back along the wire" },
        ],
        draw: (p, nodes, { t }) =>
          meteors1d(nodes.length, t, p).map((b) => fade(p.background, p.color, b)),
      }),
      "3d": variant<Meteors3DParams>({
        defaults: () => ({
          color: RED,
          background: OFF,
          spawnInterval: 0.6,
          direction: { x: 0, y: -1, z: 0 },
          speed: 1,
          trailDuration: 0.4,
          width: 0.1,
          seed: 1,
        }),
        settings: [
          color(),
          background,
          spawnInterval(0.05, 0.05),
          {
            kind: "number",
            key: "trailDuration",
            label: "Trail Duration (s)",
            min: 0.05,
            step: 0.05,
          },
          width("Trail Width"),
          speedSetting("Travel Speed"),
          ...(["x", "y", "z"] as const).map((c): Setting => ({
            kind: "number",
            key: `direction.${c}`,
            label: `Direction ${c.toUpperCase()}`,
            step: 0.1,
          })),
        ],
        draw: (p, nodes, { t }) =>
          meteors3d(nodes, t, p).map((b) => fade(p.background, p.color, b)),
      }),
    },
  },
  {
    id: "spiral",
    name: "Spiral",
    group: "Movement",
    shared: ["armCount"],
    variants: {
      "2d": clipSpeed({
        defaults: () => ({
          palette: [
            { color: { r: 0, g: 0, b: 0 } },
            { color: { r: 255, g: 120, b: 0 } },
            { color: { r: 255, g: 255, b: 200 } },
          ] as Palette,
          armCount: 6,
          radialFalloff: 0.3,
        }),
        settings: [
          { kind: "number", key: "armCount", label: "Arm Count", min: 1, step: 1 },
          {
            kind: "number",
            key: "radialFalloff",
            label: "Radial Falloff",
            min: 0,
            max: 1,
            step: 0.05,
          },
          palette,
        ],
        draw: across(
          (p, { t }) =>
            (u, v) =>
              spiral(u, v, t, p),
        ),
      }),
      "3d": clipSpeed({
        defaults: () => ({
          palette: [
            { color: { r: 0, g: 0, b: 0 } },
            { color: { r: 0, g: 180, b: 255 } },
            { color: { r: 220, g: 255, b: 255 } },
          ] as Palette,
          axis: "z" as const,
          center: { x: 0, y: 0, z: 0 },
          armCount: 4,
        }),
        settings: [
          axis("Rotation Axis"),
          ...point("center", "Center"),
          { kind: "number", key: "armCount", label: "Arm Count", min: 1, step: 1 },
          palette,
        ],
        draw: through(orbit3d),
      }),
    },
  },
  {
    id: "rain",
    name: "Rain",
    group: "Nature",
    shared: ["density"],
    preferred: "2d",
    variants: {
      "2d": clipSpeed({
        defaults: () => ({ color: RED, background: OFF, density: 0.3 }),
        settings: [
          color(),
          background,
          { kind: "number", key: "density", label: "Density", min: 0, max: 1, step: 0.05 },
        ],
        draw: across(
          (p, { t }) =>
            (u, v) =>
              rain(u, v, t, p),
        ),
      }),
      "3d": clipSpeed({
        defaults: () => ({
          color: RED,
          background: OFF,
          axis: "z" as const,
          density: 0.3,
          scale: 3,
        }),
        settings: [
          color(),
          background,
          axis("Falls Along Axis"),
          { kind: "number", key: "density", label: "Density", min: 0, max: 1, step: 0.05 },
          { kind: "number", key: "scale", label: "Scale", min: 0.01, step: 0.1 },
        ],
        draw: through(rain3d),
      }),
      "1d": variant<DripParams>({
        defaults: () => ({
          color: { r: 160, g: 220, b: 255 },
          background: null,
          density: 0.3,
          tail: 0.5,
        }),
        settings: [
          color(),
          clearBackground,
          density("Strands Dripping per Second"),
          { kind: "number", key: "tail", label: "Tail (0-1)", min: 0, max: 1, step: 0.05 },
        ],
        draw: (p, nodes, { seed, t }) => onStrands(nodes).map((s) => drips(seed, s, t, p)),
      }),
    },
  },
  {
    id: "puddles",
    name: "Puddles",
    group: "Nature",
    variants: {
      "2d": clipSpeed({
        defaults: () => ({ color: RED, background: OFF, ripple: 0.05 }),
        settings: [
          color(),
          background,
          { kind: "number", key: "ripple", label: "Ripple", min: 0, max: 1, step: 0.01 },
        ],
        draw: across(
          (p, { t }) =>
            (u, v) =>
              puddles(u, v, t, p),
        ),
      }),
    },
  },
  {
    id: "fire",
    name: "Fire",
    group: "Nature",
    preferred: "2d",
    variants: {
      "2d": clipSpeed({
        defaults: () => ({ intensity: 1, palette: DEFAULT_FIRE_PALETTE }),
        settings: [
          { kind: "number", key: "intensity", label: "Intensity", min: 0, max: 1, step: 0.05 },
          palette,
        ],
        draw: across(
          (p, { t }) =>
            (u, v) =>
              fire(u, v, t, p),
        ),
      }),
      "1d": clipSpeed({
        defaults: () => ({ intensity: 1, palette: DEFAULT_FIRE_PALETTE }),
        settings: [
          { kind: "number", key: "intensity", label: "Intensity", min: 0, max: 1, step: 0.05 },
          palette,
        ],
        // Each strand is a column of the 2D fire, burning up from the bottom
        draw: (p, nodes, { t }) =>
          onStrands(nodes).map((s) => fire(s.index * 0.73, s.down, t, p)),
      }),
    },
  },
  {
    id: "ripples",
    name: "Ripples",
    group: "Nature",
    variants: {
      "2d": variant({
        defaults: () => ({
          color: RED,
          background: OFF,
          spawnInterval: 1.5,
          speed: 1,
          width: 0.1,
          originMode: "fixed" as const,
          origin: { u: 0.5, v: 0.5 },
          seed: 1,
        }),
        settings: [
          color(),
          background,
          width("Ring Width"),
          spawnInterval(0.05, 0.05),
          {
            kind: "choice",
            key: "originMode",
            label: "Origin",
            options: [
              { value: "fixed", label: "Fixed (center)" },
              { value: "random", label: "Random" },
            ],
          },
          speedSetting("Ring Speed"),
        ],
        draw: across(
          (p, { t }) =>
            (u, v) =>
              ripples(u, v, t, p),
        ),
      }),
      "3d": variant<Shockwave3DParams & { fromMiddle?: boolean }>({
        defaults: () => ({
          fromMiddle: true,
          origin: { x: 0, y: 0, z: 0 },
          color: RED,
          background: OFF,
          speed: 1,
          width: 0.5,
        }),
        settings: [
          color(),
          background,
          // Missing from projects saved before it, which start from their origin
          { kind: "toggle", key: "fromMiddle", label: "From the middle of the lights" },
          ...point("origin", "Origin", "fromMiddle"),
          { kind: "number", key: "width", label: "Shell Width (m)", min: 0.01, step: 0.1 },
          speedSetting("Ring Speed"),
        ],
        draw: (p, nodes, { t }) => {
          const origin = p.fromMiddle ? middleOf(nodes) : p.origin;
          return nodes.map((n) => shockwave3d(n.x, n.y, n.z, t, { ...p, origin }));
        },
      }),
    },
  },
  {
    id: "plasma",
    name: "Plasma",
    group: "Nature",
    variants: {
      "2d": clipSpeed({
        defaults: () => ({
          palette: [
            { color: { r: 10, g: 0, b: 40 } },
            { color: { r: 120, g: 0, b: 180 } },
            { color: { r: 255, g: 80, b: 180 } },
            { color: { r: 255, g: 220, b: 240 } },
          ] as Palette,
          scale: 3,
        }),
        settings: [
          { kind: "number", key: "scale", label: "Scale", min: 0.1, step: 0.1 },
          palette,
        ],
        draw: across(
          (p, { t }) =>
            (u, v) =>
              plasma(u, v, t, p),
        ),
      }),
      "3d": clipSpeed({
        defaults: () => ({
          palette: [
            { color: { r: 10, g: 10, b: 30 } },
            { color: { r: 100, g: 40, b: 160 } },
            { color: { r: 255, g: 200, b: 120 } },
          ] as Palette,
          scale: 3,
        }),
        settings: [
          { kind: "number", key: "scale", label: "Scale", min: 0.01, step: 0.1 },
          palette,
        ],
        draw: through(volumetricNoise),
      }),
    },
  },
  {
    id: "lightning",
    name: "Lightning",
    group: "Nature",
    variants: {
      "2d": variant({
        defaults: () => ({
          color: RED,
          background: OFF,
          spawnInterval: 2,
          flashDuration: 0.15,
          width: 0.1,
          segments: 8,
          branchCount: 2,
          seed: 1,
        }),
        settings: [
          color(),
          background,
          spawnInterval(0.1, 0.1),
          {
            kind: "number",
            key: "flashDuration",
            label: "Flash Duration (s)",
            min: 0.01,
            step: 0.01,
          },
          { kind: "number", key: "segments", label: "Segments", min: 2, step: 1 },
          { kind: "number", key: "branchCount", label: "Branch Count", min: 0, step: 1 },
          width("Bolt Width"),
        ],
        draw: across(
          (p, { t }) =>
            (u, v) =>
              lightning(u, v, t, p),
        ),
      }),
    },
  },
  {
    id: "level_meter",
    name: "Level Meter",
    group: "Music",
    preferred: "2d",
    variants: {
      "2d": variant({
        defaults: () => ({
          bassColor: RED,
          midColor: { r: 0, g: 255, b: 0 },
          trebleColor: { r: 0, g: 128, b: 255 },
          background: OFF,
        }),
        settings: [
          color("bassColor", "Bass Color"),
          color("midColor", "Mid Color"),
          color("trebleColor", "Treble Color"),
          background,
        ],
        draw: across((p, context) => {
          const energy = energyAt(context);
          return (u, v) => vuBars(u, v, energy, p);
        }),
      }),
      "1d": variant<LevelMeter1DParams>({
        defaults: () => ({
          palette: [
            { color: { r: 0, g: 255, b: 0 } },
            { color: { r: 255, g: 255, b: 0 } },
            { color: { r: 255, g: 0, b: 0 } },
          ],
          background: OFF,
          band: "all",
          eachStrand: false,
        }),
        settings: [
          clearBackground,
          {
            kind: "choice",
            key: "band",
            label: "Follows",
            options: [
              { value: "all", label: "Everything" },
              { value: "bass", label: "Bass" },
              { value: "mid", label: "Middle" },
              { value: "treble", label: "Treble" },
            ],
          },
          { kind: "toggle", key: "eachStrand", label: "Fill up each strand" },
          palette,
        ],
        draw: (p, nodes, context) => levelMeter1d(nodes, energyAt(context), p),
      }),
    },
  },
  {
    id: "spectrum_wash",
    name: "Spectrum Wash",
    group: "Music",
    variants: {
      any: variant({
        defaults: () => ({
          palette: [
            { color: { r: 40, g: 60, b: 255 } },
            { color: { r: 200, g: 0, b: 200 } },
            { color: { r: 255, g: 60, b: 40 } },
          ] as Palette,
          sensitivity: 1,
        }),
        settings: [
          {
            kind: "number",
            key: "sensitivity",
            label: "Sensitivity",
            min: 0,
            max: 2,
            step: 0.05,
          },
          palette,
        ],
        draw: (p, nodes, context) => {
          const light = spectrumWash(energyAt(context), p);
          return nodes.map(() => light);
        },
      }),
    },
  },
  {
    id: "beat_strobe",
    name: "Beat Strobe",
    group: "Music",
    variants: {
      any: variant({
        defaults: () => ({ color: WHITE, background: null as Color | null, decay: 0.3 }),
        settings: [
          color(),
          clearBackground,
          { kind: "number", key: "decay", label: "Decay (s)", min: 0.01, step: 0.05 },
        ],
        draw: (p, nodes, context) => {
          const light = beatFlash(sinceBeat(context, p.decay), p);
          return nodes.map(() => light);
        },
      }),
    },
  },
  {
    id: "beat_sparkle",
    name: "Beat Sparkle",
    group: "Music",
    variants: {
      any: variant<BeatSparkleParams>({
        defaults: () => ({
          palette: FESTIVE,
          background: null,
          density: 0.15,
          decay: 1,
          rate: 20,
        }),
        settings: [
          palette,
          clearBackground,
          density("On at Once, on the Beat"),
          { kind: "number", key: "decay", label: "Dies Away in (s)", min: 0.05, step: 0.05 },
          { kind: "number", key: "rate", label: "Changes per Second", min: 0.1, step: 1 },
        ],
        draw: (p, nodes, context) => {
          const since = sinceBeat(context, p.decay);
          return nodes.map((n) => beatSparkle(context.seed, n.node, context.t, since, p));
        },
      }),
    },
  },
  {
    id: "explosion",
    name: "Explosion",
    group: "Celebration",
    variants: {
      "2d": clipSpeed({
        defaults: () => ({
          origin: { u: 0.5, v: 0.5 },
          color: RED,
          background: OFF,
          width: 0.1,
        }),
        settings: [color(), background, width("Ring Width")],
        draw: across(
          (p, { t }) =>
            (u, v) =>
              explosion(u, v, t, p),
        ),
      }),
      "3d": variant<Explosion3DParams>({
        defaults: () => ({ color: RED, background: null, width: 0.05 }),
        settings: [color(), clearBackground, width("Shell Width")],
        draw: (p, nodes, { t }) => explosion3d(nodes, t, p),
      }),
    },
  },
  {
    id: "fireworks",
    name: "Fireworks",
    group: "Celebration",
    variants: {
      "2d": variant({
        defaults: () => ({
          palette: FIREWORKS,
          background: OFF,
          spawnInterval: 1.2,
          particleCount: 40,
          speed: 1,
          gravity: 0.6,
          trailDuration: 0.6,
          width: 0.1,
          seed: 1,
        }),
        settings: [background, ...fireworksSettings],
        draw: across(
          (p, { t }) =>
            (u, v) =>
              fireworks(u, v, t, p),
        ),
      }),
      "3d": variant<Fireworks3DParams>({
        defaults: () => ({
          palette: FIREWORKS,
          background: null,
          spawnInterval: 1.2,
          particleCount: 50,
          speed: 0.4,
          gravity: 0.3,
          trailDuration: 0.5,
          width: 0.07,
        }),
        settings: [clearBackground, ...fireworksSettings],
        draw: (p, nodes, { seed, t }) => fireworks3d(nodes, seed, t, p),
      }),
    },
  },
  {
    id: "picture",
    name: "Picture",
    group: "Pictures",
    straightOn: true,
    variants: {
      "2d": variant<PictureParams>({
        defaults: () => ({
          picture: "",
          fit: "fit",
          background: null,
          offsetX: 0,
          offsetY: 0,
          after: "loop",
          angle: 0,
          scroll: 0,
          repeat: false,
        }),
        settings: [
          { kind: "picture", key: "picture", label: "Picture" },
          {
            kind: "choice",
            key: "fit",
            label: "Shape",
            options: [
              { value: "fit", label: "Fit: show all of it" },
              { value: "fill", label: "Fill: cover every light" },
              { value: "stretch", label: "Stretch to the lights" },
            ],
          },
          {
            kind: "choice",
            key: "after",
            label: "At the End",
            options: [
              { value: "loop", label: "Start again" },
              { value: "hold", label: "Stay on the last frame" },
              { value: "clear", label: "Show the background" },
            ],
          },
          clearBackground,
          { kind: "number", key: "offsetX", label: "Move Right (widths)", step: 0.05 },
          { kind: "number", key: "offsetY", label: "Move Up (heights)", step: 0.05 },
          { kind: "number", key: "scroll", label: "Scroll (widths/s)", step: 0.1 },
          { kind: "number", key: "angle", label: "Scroll Angle (degrees)", step: 15 },
          { kind: "toggle", key: "repeat", label: "Repeat side by side" },
        ],
        draw: (p, nodes, { scene, straightOn, t }) =>
          drawPicture(
            projectShape(scene, nodes, straightOn),
            loadedPicture(p.picture),
            t * 1000,
            p,
          ),
      }),
    },
  },
  {
    id: "face",
    name: "Face",
    group: "Pictures",
    straightOn: true,
    variants: {
      "2d": variant<FaceParams>({
        defaults: () => ({
          picture: "",
          lyrics: "",
          eyes: "blink",
          fit: "fit",
          background: null,
          offsetX: 0,
          offsetY: 0,
        }),
        settings: [
          { kind: "picture", key: "picture", label: "Face" },
          { kind: "lyrics", key: "lyrics", label: "Sings" },
          {
            kind: "choice",
            key: "eyes",
            label: "Eyes",
            options: [
              { value: "blink", label: "Blinking" },
              { value: "open", label: "Open" },
              { value: "closed", label: "Closed" },
            ],
          },
          {
            kind: "choice",
            key: "fit",
            label: "Shape",
            options: [
              { value: "fit", label: "Fit: show all of it" },
              { value: "fill", label: "Fill: cover every light" },
              { value: "stretch", label: "Stretch to the lights" },
            ],
          },
          clearBackground,
          { kind: "number", key: "offsetX", label: "Move Right (widths)", step: 0.05 },
          { kind: "number", key: "offsetY", label: "Move Up (heights)", step: 0.05 },
        ],
        draw: (p, nodes, { scene, straightOn, t, frame, seed, lyrics }) =>
          drawFace(projectShape(scene, nodes, straightOn), p, lyrics, frame, t * 1000, seed),
      }),
    },
  },
];

const BY_ID: Record<string, EffectDefinition> = Object.fromEntries(
  EFFECTS.map((e) => [e.id, e]),
);

export function findEffect(id: string): EffectDefinition | undefined {
  return BY_ID[id];
}

/** A value in some params, by a path like `origin.x` */
export function getSetting(params: Params, key: string): unknown {
  return key.split(".").reduce<unknown>((at, k) => (at as Params | undefined)?.[k], params);
}

/** Change a value in some params, by a path like `origin.x` */
export function setSetting(params: Params, key: string, value: unknown) {
  const path = key.split(".");
  const last = path.pop() as string;
  let at = params;
  for (const k of path) {
    if (typeof at[k] !== "object" || at[k] === null) at[k] = {};
    at = at[k] as Params;
  }
  at[last] = value;
}

const isColor = (value: unknown) =>
  typeof value === "object" && value !== null && "r" in value && "g" in value && "b" in value;

/**
 * Settings for an effect in another dimension, keeping those that mean the same in both:
 * colours, palettes, speed, and what the effect says is `shared`. Others, such as
 * positions and sizes, are measured differently in each, so start again.
 */
export function carryOver(effect: EffectDefinition, from: Params, to: Params): Params {
  const keep = (key: string, value: unknown) => {
    if (!(key in to)) return false;
    if (isColor(value)) return isColor(to[key]);
    if (key === "palette") return Array.isArray(value) && Array.isArray(to[key]);
    return (key === "speed" || effect.shared?.includes(key)) && typeof value === typeof to[key];
  };
  const kept = Object.entries(from).filter(([key, value]) => keep(key, value));
  return { ...to, ...structuredClone(Object.fromEntries(kept)) };
}

/** Lower-case words a search for an effect can match */
function matches(effect: EffectDefinition, search: string): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const name = effect.name.toLowerCase();
  return words.every((w) => name.includes(w));
}

/** The effects that match a search, in their groups */
export function searchEffects(
  search: string,
): { group: EffectGroup; effects: EffectDefinition[] }[] {
  return GROUPS.map((group) => ({
    group,
    effects: EFFECTS.filter((e) => e.group === group && matches(e, search)),
  })).filter((g) => g.effects.length > 0);
}
