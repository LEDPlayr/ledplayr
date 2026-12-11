/**
 * Effects where each light does its own thing, wherever it is.
 *
 * Like every effect, each is a pure function of time. Randomness comes from hashing the
 * clip, the light and a slot of time, so any frame can be drawn without the ones before
 * it, and two clips of the same effect don't do the same thing.
 */
import type { Color } from "#lib/client/index.js";
import type { Palette } from "#lib/effects2d.js";

import { normalizePalette } from "#lib/effects2d.js";
import { hashSeed } from "#lib/rng.js";

/** A colour, and how much of what's below it covers. Unset is all of it. */
export type Light = Color & { a?: number };

/** Shows whatever is below */
const CLEAR: Light = { r: 0, g: 0, b: 0, a: 0 };

/** A colour, or `null` to show whatever is below */
type Background = Color | null;

const over = (background: Background): Light => background ?? CLEAR;

/** 0 to 1, the same every time for the same clip, light, slot and purpose */
export function chance(seed: number, light: number, slot: number, purpose: number): number {
  return hashSeed(hashSeed(hashSeed(seed, light), slot), purpose) / 4294967296;
}

/** One of a palette's colours, chosen by `x` from 0 to 1 */
function pick(palette: Palette, x: number): Color {
  const stops = normalizePalette(palette);
  return stops[Math.min(stops.length - 1, Math.floor(x * stops.length))]?.color ?? CLEAR;
}

/** From `from` toward `to` by `k`, from 0 to 1. Fading from clear fades in over what's
 * below. */
export function fade(from: Light, to: Light, k: number): Light {
  const t = Math.max(0, Math.min(1, k));
  const a = (from.a ?? 1) + ((to.a ?? 1) - (from.a ?? 1)) * t;
  // A clear colour's own RGB doesn't matter
  const start = from.a === 0 ? to : from;
  const end = to.a === 0 ? from : to;
  const mixed = {
    r: start.r + (end.r - start.r) * t,
    g: start.g + (end.g - start.g) * t,
    b: start.b + (end.b - start.b) * t,
  };
  return a === 1 ? mixed : { ...mixed, a };
}

/** Where a light is in its own slots of `length` seconds. Each light's slots start at a
 * different time, so they don't all change together. */
function slotAt(seed: number, light: number, t: number, length: number) {
  const at = t / Math.max(length, 1e-3) + chance(seed, light, 0, 0);
  const slot = Math.floor(at);
  return { slot, phase: at - slot };
}

export interface TwinkleParams {
  /** The colours twinkles can be, chosen at random */
  palette: Palette;
  background: Background;
  /** 0 to 1, how many of the lights are twinkling at once */
  density: number;
  /** Seconds the longest twinkles take to fade in and out. Others take as little as half
   * as long. */
  duration: number;
  /** 0 to 1, how much of each twinkle is spent fading in. 0 comes on at once and fades
   * out. Unset is half, which projects saved before it have. */
  rise?: number;
}

// Twinkles last between this much and all of their `duration`
const SHORTEST_TWINKLE = 0.5;

/** Lights fade in to a colour and back out, at random, each for a different length of
 * time */
export function twinkle(seed: number, light: number, t: number, p: TwinkleParams): Light {
  const { slot, phase } = slotAt(seed, light, t, p.duration);
  // Shorter twinkles cover less of their slot, so there are more of them
  const average = (1 + SHORTEST_TWINKLE) / 2;
  if (chance(seed, light, slot, 1) >= p.density / average) return over(p.background);
  const length = SHORTEST_TWINKLE + (1 - SHORTEST_TWINKLE) * chance(seed, light, slot, 3);
  const start = (1 - length) * chance(seed, light, slot, 4);
  const along = (phase - start) / length;
  if (along < 0 || along >= 1) return over(p.background);
  const color = pick(p.palette, chance(seed, light, slot, 2));
  const rise = Math.max(0, Math.min(1, p.rise ?? 0.5));
  const k = along < rise ? along / rise : (1 - along) / (1 - rise);
  return fade(over(p.background), color, k);
}

export interface SparkleParams {
  color: Color;
  background: Background;
  /** 0 to 1, how many of the lights are on at once */
  density: number;
  /** How many times a second each light might change */
  rate: number;
}

/** Lights flick fully on and off, at random */
export function sparkle(seed: number, light: number, t: number, p: SparkleParams): Light {
  const { slot } = slotAt(seed, light, t, 1 / Math.max(p.rate, 1e-3));
  return chance(seed, light, slot, 1) < p.density ? p.color : over(p.background);
}

export interface BeatSparkleParams {
  /** The colours sparkles can be, chosen at random */
  palette: Palette;
  background: Background;
  /** 0 to 1, how many of the lights are on at once, just after a beat */
  density: number;
  /** Seconds after a beat until the sparkles have died away */
  decay: number;
  /** How many times a second each light might change */
  rate: number;
}

/** Lights flick on and off at random after each beat, fewer and fewer until the next.
 * `sinceBeat` is the seconds since the last beat, or `Infinity` if there wasn't one. */
export function beatSparkle(
  seed: number,
  light: number,
  t: number,
  sinceBeat: number,
  p: BeatSparkleParams,
): Light {
  if (!(sinceBeat < p.decay)) return over(p.background);
  const { slot } = slotAt(seed, light, t, 1 / Math.max(p.rate, 1e-3));
  const density = p.density * (1 - sinceBeat / p.decay);
  if (chance(seed, light, slot, 1) >= density) return over(p.background);
  return pick(p.palette, chance(seed, light, slot, 2));
}

interface BeatFlashParams {
  color: Color;
  background: Background;
  /** Seconds the flash takes to fade */
  decay: number;
}

/** A flash on each beat, fading back over `decay` seconds */
export function beatFlash(sinceBeat: number, p: BeatFlashParams): Light {
  const k = p.decay > 0 ? Math.max(0, 1 - sinceBeat / p.decay) : 0;
  return fade(over(p.background), p.color, k);
}

export interface StrobeParams {
  color: Color;
  background: Background;
  /** Flashes a second */
  rate: number;
  /** 0 to 1, how much of each flash it's on */
  duty: number;
}

/** Every light flashes together */
export function strobe(t: number, p: StrobeParams): Light {
  const phase = t * p.rate - Math.floor(t * p.rate);
  return phase < p.duty ? p.color : over(p.background);
}

export interface FadeParams {
  from: Background;
  to: Background;
}

/** From one colour to another over the clip. `progress` is 0 to 1 through it. */
export function fadeBetween(progress: number, p: FadeParams): Light {
  return fade(over(p.from), over(p.to), progress);
}

/**
 * A palette's colour at `x`, going round from the last colour back to the first. The
 * palette's positions, from 0 to 1, are squeezed up to leave room for going back, so
 * that takes as long as going between two colours does on average.
 */
export function cyclicLookup(palette: Palette, x: number): Color {
  const stops = normalizePalette(palette);
  if (stops.length < 2) return stops[0]?.color ?? CLEAR;
  const squeeze = (stops.length - 1) / stops.length;
  const round = [
    ...stops.map((s) => ({ color: s.color, position: s.position * squeeze })),
    { color: stops[0].color, position: 1 },
  ];
  const at = x - Math.floor(x);
  const next = round.findIndex((s) => s.position > at);
  const before = round[Math.max(0, next - 1)];
  const after = round[next === -1 ? round.length - 1 : next];
  const span = after.position - before.position;
  return fade(before.color, after.color, span > 0 ? (at - before.position) / span : 0);
}

export interface RandomColoursParams {
  palette: Palette;
  /** Seconds between each light's changes */
  interval: number;
  /** 0 to 1, how much of each interval is spent fading from the last colour */
  blend: number;
}

/** Each light changes to a random colour from the palette */
export function randomColours(
  seed: number,
  light: number,
  t: number,
  p: RandomColoursParams,
): Light {
  const { slot, phase } = slotAt(seed, light, t, p.interval);
  const color = pick(p.palette, chance(seed, light, slot, 1));
  if (p.blend <= 0 || phase >= p.blend) return color;
  return fade(pick(p.palette, chance(seed, light, slot - 1, 1)), color, phase / p.blend);
}
