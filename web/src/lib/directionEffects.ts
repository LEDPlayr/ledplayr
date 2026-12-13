/**
 * Effects that run in a direction: along the wire, or through the space the lights are
 * in. Like every effect, each is a pure function of time.
 *
 * Along the wire, some effects run down or up each strand, such as an icicle, rather than
 * the whole wire. Which end is up is worked out from where the strand's ends are.
 */
import type { Color } from "#lib/client/index.js";
import type { BandEnergy, Palette } from "#lib/effects2d.js";
import type { DisplayNode } from "#lib/layout.js";
import type { Light } from "#lib/lightEffects.js";

import { normalizePalette, paletteLookup } from "#lib/effects2d.js";
import { chance, fade } from "#lib/lightEffects.js";

const CLEAR: Light = { r: 0, g: 0, b: 0, a: 0 };
const over = (background: Color | null): Light => background ?? CLEAR;

export type Axis = "x" | "y" | "z";
const AXES: Axis[] = ["x", "y", "z"];

/** Where each light is on its strand: which run of the strand it's in, and how far from
 * the top, from 0 to 1 */
export interface OnStrand {
  /** The first light of the run, which is the same for every light in it */
  run: number;
  /** Which run this is among the lights, from 0 */
  index: number;
  /** 0 at the top of the strand, 1 at the bottom */
  down: number;
}

/**
 * Splits lights into runs on the same strand, in order. A strand wired from the bottom
 * up is measured from its far end, so `down` is always down.
 */
export function onStrands(nodes: DisplayNode[]): OnStrand[] {
  const result: OnStrand[] = [];
  let start = 0;
  let index = 0;
  for (let i = 1; i <= nodes.length; i++) {
    if (i < nodes.length && nodes[i].strand === nodes[start].strand) continue;
    const length = i - start;
    const upward = nodes[i - 1].y > nodes[start].y;
    for (let k = 0; k < length; k++) {
      const along = length > 1 ? k / (length - 1) : 0;
      result.push({ run: nodes[start].node, index, down: upward ? 1 - along : along });
    }
    index++;
    start = i;
  }
  return result;
}

/** The middle of the lights, and the size of the largest side of the box around them */
function bounds(nodes: DisplayNode[]) {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const n of nodes) {
    for (const a of AXES) {
      min[a] = Math.min(min[a], n[a]);
      max[a] = Math.max(max[a], n[a]);
    }
  }
  const centre = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
  const size = Math.max(max.x - min.x, max.y - min.y, max.z - min.z) || 1;
  return { min, max, centre, size };
}

/** The middle of the box around the lights */
export function middleOf(nodes: DisplayNode[]) {
  return bounds(nodes).centre;
}

/** 0 to 1 along an axis of the box around the lights */
export function acrossBox(nodes: DisplayNode[], axis: Axis): number[] {
  const { min, max } = bounds(nodes);
  const length = max[axis] - min[axis];
  return nodes.map((n) => (length > 0 ? (n[axis] - min[axis]) / length : 0.5));
}

/** Colours to use one after another, from a palette's stops */
const colorsOf = (palette: Palette) => normalizePalette(palette).map((s) => s.color);

/** The colour of the stripe at `position`, measured in stripes */
function stripeAt(colors: Color[], position: number): Color {
  if (colors.length === 0) return CLEAR;
  const i = Math.floor(position) % colors.length;
  return colors[i < 0 ? i + colors.length : i];
}

/** 1 to move forward, -1 back, or 0 to stay still */
type Movement = 1 | -1 | 0;

export interface Stripes1DParams {
  colors: Palette;
  /** Lights in each stripe */
  width: number;
  movement: Movement;
  /** Stripes start in the middle, and go out to each end */
  mirror: boolean;
}

/** Stripes move a stripe a second, along the wire */
export function stripes1d(count: number, t: number, p: Stripes1DParams): Color[] {
  const colors = colorsOf(p.colors);
  const middle = (count - 1) / 2;
  return Array.from({ length: count }, (_, i) => {
    const along = p.mirror ? Math.abs(i - middle) : i;
    return stripeAt(colors, along / Math.max(p.width, 1e-3) - t * p.movement);
  });
}

export interface Stripes2DParams {
  colors: Palette;
  /** Of the view, from 0 to 1 */
  width: number;
  /** Degrees. 0 is upright stripes, moving across. */
  angle: number;
  movement: Movement;
}

export function stripes2d(u: number, v: number, t: number, p: Stripes2DParams): Color {
  const a = (p.angle * Math.PI) / 180;
  const across = u * Math.cos(a) + v * Math.sin(a);
  return stripeAt(colorsOf(p.colors), across / Math.max(p.width, 1e-3) - t * p.movement);
}

export interface Stripes3DParams {
  colors: Palette;
  /** The stripes go round this, through the middle of the lights */
  axis: Axis;
  /** How many times the colours go round */
  repeats: number;
  /** Turns the stripes make per metre along the axis. 0 is straight. */
  twist: number;
  movement: Movement;
}

/** Stripes round an axis through the middle of the lights. Twisted, they spiral, which
 * makes a barber's pole on a round prop. */
export function stripes3d(nodes: DisplayNode[], t: number, p: Stripes3DParams): Color[] {
  const colors = colorsOf(p.colors);
  const { centre } = bounds(nodes);
  const [a, b] = AXES.filter((x) => x !== p.axis);
  const around = Math.max(1, Math.round(p.repeats)) * colors.length;
  return nodes.map((n) => {
    const turn = Math.atan2(n[b] - centre[b], n[a] - centre[a]) / (2 * Math.PI);
    const along = n[p.axis] - centre[p.axis];
    return stripeAt(colors, (turn + along * p.twist) * around - t * p.movement);
  });
}

export interface DripParams {
  color: Color;
  background: Color | null;
  /** 0 to 1, the chance each strand drips each second */
  density: number;
  /** 0 to 1, how much of the strand the drip's tail covers */
  tail: number;
}

/** Drips run down each strand, taking a second to fall */
export function drips(seed: number, strand: OnStrand, t: number, p: DripParams): Light {
  const at = t + chance(seed, strand.run, 0, 0);
  const slot = Math.floor(at);
  if (chance(seed, strand.run, slot, 1) >= p.density) return over(p.background);
  const tail = Math.max(0.05, p.tail);
  const behind = (at - slot) * (1 + tail) - strand.down;
  if (behind < 0 || behind > tail) return over(p.background);
  return fade(over(p.background), p.color, 1 - behind / tail);
}

export interface Meteors1DParams {
  color: Color;
  background: Color;
  spawnInterval: number;
  /** Lengths of the wire per second */
  speed: number;
  trailDuration: number;
  /** Of the wire, from 0 to 1 */
  width: number;
  seed: number;
  /** Along the wire, or back */
  reverse: boolean;
}

/** How brightly a meteor's head and trail cover a point `behind` it, in the same units
 * as `width` */
function trail(behind: number, speed: number, width: number, duration: number): number {
  if (behind < -width) return 0;
  if (behind < 0) return 1 + behind / width;
  const since = behind / speed;
  return since > duration ? 0 : 1 - since / duration;
}

/** Meteors run along the wire, each a little faster or slower than the last */
export function meteors1d(count: number, t: number, p: Meteors1DParams): number[] {
  const brightness = Array<number>(count).fill(0);
  if (p.spawnInterval <= 0 || p.speed <= 0) return brightness;
  const life = (1 + 2 * p.width) / (p.speed * 0.7) + p.trailDuration;
  const first = Math.max(0, Math.floor((t - life) / p.spawnInterval));
  for (let k = first; k <= Math.floor(t / p.spawnInterval); k++) {
    const speed = p.speed * (0.7 + 0.6 * chance(p.seed, 0, k, 1));
    const head = -p.width + speed * (t - k * p.spawnInterval);
    for (let i = 0; i < count; i++) {
      const along = count > 1 ? i / (count - 1) : 0;
      const at = p.reverse ? 1 - along : along;
      const b = trail(head - at, speed, p.width, p.trailDuration);
      if (b > brightness[i]) brightness[i] = b;
    }
  }
  return brightness;
}

export interface Meteors3DParams {
  color: Color;
  background: Color;
  spawnInterval: number;
  /** Which way they go, in space. Only the direction matters. */
  direction: { x: number; y: number; z: number };
  /** Sizes of the lights per second, measured across the widest side */
  speed: number;
  trailDuration: number;
  /** Of the widest side, from 0 to 1 */
  width: number;
  seed: number;
}

/** Meteors fly through the space, across the lights from one side to the other */
export function meteors3d(nodes: DisplayNode[], t: number, p: Meteors3DParams): number[] {
  const brightness = Array<number>(nodes.length).fill(0);
  if (p.spawnInterval <= 0 || p.speed <= 0) return brightness;
  const length = Math.hypot(p.direction.x, p.direction.y, p.direction.z) || 1;
  const d = { x: p.direction.x / length, y: p.direction.y / length, z: p.direction.z / length };
  // Two directions square to it, to spread the meteors out sideways
  const helper = Math.abs(d.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const cross = (a: typeof d, b: typeof d) => ({
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  });
  const side1 = cross(d, helper);
  const s1 = Math.hypot(side1.x, side1.y, side1.z);
  const e1 = { x: side1.x / s1, y: side1.y / s1, z: side1.z / s1 };
  const e2 = cross(d, e1);
  const points = fromMiddle(nodes);

  const life = (1.8 + 2 * p.width) / p.speed + p.trailDuration;
  const first = Math.max(0, Math.floor((t - life) / p.spawnInterval));
  for (let k = first; k <= Math.floor(t / p.spawnInterval); k++) {
    const j1 = (chance(p.seed, 0, k, 1) - 0.5) * 0.9;
    const j2 = (chance(p.seed, 0, k, 2) - 0.5) * 0.9;
    const origin = {
      x: -d.x * 0.9 + e1.x * j1 + e2.x * j2,
      y: -d.y * 0.9 + e1.y * j1 + e2.y * j2,
      z: -d.z * 0.9 + e1.z * j1 + e2.z * j2,
    };
    const head = p.speed * (t - k * p.spawnInterval);
    points.forEach((q, i) => {
      const rel = { x: q.x - origin.x, y: q.y - origin.y, z: q.z - origin.z };
      const along = rel.x * d.x + rel.y * d.y + rel.z * d.z;
      const off = Math.hypot(rel.x - d.x * along, rel.y - d.y * along, rel.z - d.z * along);
      const b =
        Math.max(0, 1 - off / Math.max(p.width, 1e-3)) *
        trail(head - along, p.speed, p.width, p.trailDuration);
      if (b > brightness[i]) brightness[i] = b;
    });
  }
  return brightness;
}

export interface LevelMeter1DParams {
  /** Colours along the meter, from the start of the wire */
  palette: Palette;
  background: Color | null;
  band: "all" | "bass" | "mid" | "treble";
  /** Fills each strand by itself, rather than the whole wire */
  eachStrand: boolean;
}

/** Fills along the wire as the music gets louder */
export function levelMeter1d(
  nodes: DisplayNode[],
  energy: BandEnergy,
  p: LevelMeter1DParams,
): Light[] {
  const level = Math.max(
    0,
    Math.min(
      1,
      p.band === "all" ? (energy.bass + energy.mid + energy.treble) / 3 : energy[p.band],
    ),
  );
  // Up each strand, or along the whole wire
  const positions = p.eachStrand
    ? onStrands(nodes).map((s) => 1 - s.down)
    : nodes.map((_, i) => (nodes.length > 1 ? i / (nodes.length - 1) : 0));
  return positions.map((at) =>
    level > 0 && at <= level ? paletteLookup(p.palette, at) : over(p.background),
  );
}

/** Each light's place from the middle of the lights, in sizes of the lights */
function fromMiddle(nodes: DisplayNode[]) {
  const { centre, size } = bounds(nodes);
  return nodes.map((n) => ({
    x: (n.x - centre.x) / size,
    y: (n.y - centre.y) / size,
    z: (n.z - centre.z) / size,
  }));
}

export interface Explosion3DParams {
  color: Color;
  background: Color | null;
  /** Of the widest side, from 0 to 1 */
  width: number;
}

/** A shell that grows out from the middle of the lights, a size of them a second, and
 * fades */
export function explosion3d(nodes: DisplayNode[], t: number, p: Explosion3DParams): Light[] {
  const points = fromMiddle(nodes);
  const fadeOut = Math.max(0, 1 - t * 0.3);
  return points.map((q) => {
    const off = Math.abs(Math.hypot(q.x, q.y, q.z) - t);
    const k = Math.max(0, 1 - off / Math.max(p.width, 1e-3)) * fadeOut;
    return fade(over(p.background), p.color, k);
  });
}

export interface Fireworks3DParams {
  palette: Palette;
  background: Color | null;
  spawnInterval: number;
  /** Sparks in each burst */
  particleCount: number;
  /** Sizes of the lights per second */
  speed: number;
  /** Sizes of the lights per second, each second */
  gravity: number;
  /** Seconds each spark's trail lasts */
  trailDuration: number;
  /** Of the widest side, from 0 to 1 */
  width: number;
}

// Seconds the sparks fly for, fading toward the end
const SPARK_FLIGHT = 1;
const TRAIL_SAMPLES = 8;

/** Shells burst on the higher lights, one after another, each in a colour from the
 * palette. Their sparks fly out every way, and fall. */
export function fireworks3d(
  nodes: DisplayNode[],
  seed: number,
  t: number,
  p: Fireworks3DParams,
): Light[] {
  const points = fromMiddle(nodes);
  const brightness = Array<number>(nodes.length).fill(0);
  const colorOf = Array<Color>(nodes.length).fill(CLEAR);
  if (p.spawnInterval <= 0 || p.particleCount < 1) return points.map(() => over(p.background));
  const trailLength = Math.max(p.trailDuration, 1e-3);
  const width = Math.max(p.width, 1e-3);
  const life = SPARK_FLIGHT + trailLength;
  const first = Math.max(0, Math.floor((t - life) / p.spawnInterval));
  const colors = colorsOf(p.palette);
  const high = points.filter((q) => q.y >= 0);

  for (let k = first; k <= Math.floor(t / p.spawnInterval); k++) {
    const age = t - k * p.spawnInterval;
    if (age < 0 || age > life) continue;
    // On one of the higher lights, so the sparks spread over lights rather than the
    // space between them
    const centre = high[Math.floor(chance(seed, 0, k, 1) * high.length)];
    const color = colors[Math.floor(chance(seed, 0, k, 4) * colors.length)] ?? CLEAR;
    const at = (d: { x: number; y: number; z: number }, s: number) => ({
      x: centre.x + d.x * s,
      y: centre.y + d.y * s - 0.5 * p.gravity * s * s,
      z: centre.z + d.z * s,
    });
    // Nothing further than the fastest spark could reach
    const reach = p.speed * SPARK_FLIGHT + 0.5 * p.gravity * SPARK_FLIGHT ** 2 + width;

    const sparks = Array.from({ length: Math.round(p.particleCount) }, (_, j) => {
      const up = 2 * chance(seed, j + 1, k, 1) - 1;
      const round = 2 * Math.PI * chance(seed, j + 1, k, 2);
      const across = Math.sqrt(1 - up * up);
      const speed = p.speed * (0.6 + 0.4 * chance(seed, j + 1, k, 3));
      return {
        x: across * Math.cos(round) * speed,
        y: up * speed,
        z: across * Math.sin(round) * speed,
      };
    });

    points.forEach((q, i) => {
      if (Math.hypot(q.x - centre.x, q.y - centre.y, q.z - centre.z) > reach) return;
      for (const d of sparks) {
        for (let n = 0; n <= TRAIL_SAMPLES; n++) {
          const s = age - (trailLength * n) / TRAIL_SAMPLES;
          if (s < 0) break;
          if (s > SPARK_FLIGHT) continue;
          const pos = at(d, s);
          const off = Math.hypot(q.x - pos.x, q.y - pos.y, q.z - pos.z);
          const b =
            Math.max(0, 1 - off / width) *
            (1 - (age - s) / trailLength) *
            (1 - (s / SPARK_FLIGHT) ** 2);
          if (b > brightness[i]) {
            brightness[i] = b;
            colorOf[i] = color;
          }
        }
      }
    });
  }
  return brightness.map((b, i) =>
    b > 0 ? fade(over(p.background), colorOf[i], b) : over(p.background),
  );
}
