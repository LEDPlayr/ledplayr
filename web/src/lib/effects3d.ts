import type { Color } from "#lib/client/index.js";
import type { Palette } from "#lib/effects2d.js";

import { createNoise3D } from "simplex-noise";

import { paletteLookup } from "#lib/effects2d.js";
import { mulberry32 } from "#lib/rng.js";

/**
 * Coordinate convention for every effect in this module: `x,y,z` are a
 * node's *real* world-space position (from the xLights virtual display map,
 * see `#lib/displayMap.ts`) - not a camera-projected `u,v` like
 * `#lib/effects2d.ts`. That's the whole point of this module: these
 * effects look identical regardless of which saved camera/scene is being
 * viewed through, since they never go through `#lib/projection.ts` at all
 * (see `evaluate3DClip` in `#lib/sequenceCompositor.ts`). `t` is seconds
 * elapsed since the clip's `start_frame`, same as every 2D effect.
 *
 * Same pure-function-of-(x,y,z,t,params) shape as `effects2d.ts` for the
 * same reason: instant scrubbing/seeking and consistent live-preview/bake
 * output with no replay of prior frames.
 */

export type Axis3D = "x" | "y" | "z";

// A different seed than effects2d.ts's noise3D so 2D and 3D effects don't
// coincidentally look correlated when used in the same project.
const noise3D = createNoise3D(mulberry32(7331));

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mixColor(a: Color, b: Color, t: number): Color {
  const c = Math.max(0, Math.min(1, t));
  return {
    r: lerp(a.r, b.r, c),
    g: lerp(a.g, b.g, c),
    b: lerp(a.b, b.b, c),
  };
}

export interface Rain3DParams {
  color: Color;
  background: Color;
  /** Which world axis is "down" - streaks fall along this axis. */
  axis: Axis3D;
  /** 0-1: proportion of the model covered by falling streaks at any instant. */
  density: number;
  /** How fast streaks fall, in world-units per second. */
  speed: number;
  /** Spatial frequency across the two non-falling axes. */
  scale: number;
}

/** Falls along a real world axis rather than screen-space `v`, so - unlike
 * `effects2d.ts`'s `rain` - it looks the same (falling the same physical
 * direction) no matter which camera/scene is selected to view it, or if
 * none is. */
export function rain3d(x: number, y: number, z: number, t: number, p: Rain3DParams): Color {
  const along = p.axis === "x" ? x : p.axis === "y" ? y : z;
  const otherA = p.axis === "x" ? y : x;
  const otherB = p.axis === "z" ? y : z;
  const n = noise3D(otherA * p.scale, otherB * p.scale, along * p.scale - t * p.speed);
  const threshold = 1 - p.density * 2;
  return n > threshold ? p.color : p.background;
}

export interface Shockwave3DParams {
  origin: { x: number; y: number; z: number };
  color: Color;
  background: Color;
  /** How fast the shockwave's radius grows, in world-units per second. */
  speed: number;
  /** Shell thickness, in world-units. */
  width: number;
}

/** A spherical shockwave measured by true 3D distance from `origin`, so -
 * unlike `effects2d.ts`'s `explosion`, which measures 2D distance in a
 * single camera's projected `u,v` and is therefore an ellipse from any
 * other angle - this is a geometrically correct sphere from every angle. */
export function shockwave3d(
  x: number,
  y: number,
  z: number,
  t: number,
  p: Shockwave3DParams,
): Color {
  const d = Math.hypot(x - p.origin.x, y - p.origin.y, z - p.origin.z);
  const radius = t * p.speed;
  const distFromShell = Math.abs(d - radius);
  const shellIntensity = Math.max(0, 1 - distFromShell / p.width);
  const fade = Math.max(0, 1 - t * 0.3);
  return mixColor(p.background, p.color, shellIntensity * fade);
}

export interface Orbit3DParams {
  palette: Palette;
  /** Axis the band rotates around. */
  axis: Axis3D;
  center: { x: number; y: number; z: number };
  /** Number of rotating bands. */
  armCount: number;
  /** Rotation speed, in revolutions per second. Negative reverses direction. */
  speed: number;
}

/** Rotating color bands around a real 3D axis through `center` - reads as
 * "going around" the model from any camera angle, unlike a 2D effect that
 * can only rotate within one camera's projected plane. */
export function orbit3d(x: number, y: number, z: number, t: number, p: Orbit3DParams): Color {
  const dx = x - p.center.x;
  const dy = y - p.center.y;
  const dz = z - p.center.z;
  const [a1, a2] = p.axis === "z" ? [dx, dy] : p.axis === "y" ? [dx, dz] : [dy, dz];
  const angle = Math.atan2(a2, a1);
  const wave = (Math.sin(angle * p.armCount + t * p.speed * 2 * Math.PI) + 1) / 2;
  return paletteLookup(p.palette, wave);
}

export interface VolumetricNoiseParams {
  palette: Palette;
  /** Spatial frequency of the noise field. */
  scale: number;
  /** How fast the pattern animates, in cycles per second. */
  speed: number;
}

/** 3D simplex noise sampled directly at `(x, y, z)` - genuinely
 * depth-varying (two nodes at the same projected `u,v` but different real
 * `z` see different values), unlike `effects2d.ts`'s `fire`/`plasma`, which
 * only ever sample a 2D projected plane and merely *look* volumetric from
 * one angle. */
export function volumetricNoise(
  x: number,
  y: number,
  z: number,
  t: number,
  p: VolumetricNoiseParams,
): Color {
  const n = (noise3D(x * p.scale, y * p.scale, z * p.scale + t * p.speed) + 1) / 2;
  return paletteLookup(p.palette, n);
}
