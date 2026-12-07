import type { Color } from "#lib/client/index.js";
import type { UV } from "#lib/projection.js";

import { createNoise3D } from "simplex-noise";

import { particleTrailBrightness, spawnedParticles } from "#lib/particles.js";
import { hashSeed, mulberry32 } from "#lib/rng.js";

/**
 * Coordinate convention used by every effect in this module: `u,v` are
 * normalized 0-1 within a model's projected bounding box (see
 * `#lib/projection.ts`), with `v=0` the top/up side and `v=1` the
 * bottom/down side of the model as seen from the chosen camera. `t` is
 * seconds elapsed since the clip's `start_frame`.
 *
 * Every effect here is a pure function of `(u, v, t, params)` - no
 * module-level mutable state - built from noise fields sampled at a
 * position that moves with `t` (rather than a stateful simulation), so any
 * frame can be evaluated directly without replaying earlier frames. This is
 * what makes the timeline's scrubbing/seeking instant.
 */

const noise3D = createNoise3D(mulberry32(1337));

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

/** A single color stop in a {@link Palette}. `position` is 0-1; when a
 * stop's `position` is omitted, {@link normalizePalette} fills it in by
 * spacing every unpositioned stop evenly across the gaps left by any
 * explicitly-positioned ones. */
export interface PaletteStop {
  color: Color;
  position?: number;
}

/** An ordered list of color stops interpolated by {@link paletteLookup}.
 * Shared across every effect that offers a user-editable gradient (Plasma,
 * Ripples, Spiral, Fire, ...) instead of each effect inventing its own
 * fixed-size color list. */
export type Palette = PaletteStop[];

/** Fills in any missing `position` with an even spacing across `[0,1]` and
 * returns stops sorted by position. Pure - never mutates its input - so a
 * param object holding a `Palette` can be normalized on every lookup without
 * needing a separate "save-time" normalization pass. */
export function normalizePalette(palette: Palette): Required<PaletteStop>[] {
  if (palette.length === 0) {
    return [];
  }
  if (palette.length === 1) {
    return [{ color: palette[0].color, position: palette[0].position ?? 0 }];
  }

  const positioned = palette.map((stop, i) => ({
    color: stop.color,
    position: stop.position ?? i / (palette.length - 1),
  }));

  return positioned.sort((a, b) => a.position - b.position);
}

export function paletteLookup(palette: Palette, t: number): Color {
  const stops = normalizePalette(palette);
  const clamped = Math.max(stops[0].position, Math.min(stops[stops.length - 1].position, t));

  let i = 0;
  while (i < stops.length - 2 && stops[i + 1].position < clamped) {
    i++;
  }

  const a = stops[i];
  const b = stops[Math.min(i + 1, stops.length - 1)];
  const span = b.position - a.position;
  const frac = span === 0 ? 0 : (clamped - a.position) / span;
  return mixColor(a.color, b.color, frac);
}

export interface RainParams {
  color: Color;
  background: Color;
  /** 0-1: proportion of the model covered by falling streaks at any instant. */
  density: number;
  /** How fast streaks fall, in normalized v-units per second. */
  speed: number;
}

export function rain(u: number, v: number, t: number, p: RainParams): Color {
  const n = noise3D(u * 8, v * 4 - t * p.speed, 0);
  const threshold = 1 - p.density * 2;
  return n > threshold ? p.color : p.background;
}

export interface PuddlesParams {
  color: Color;
  background: Color;
  /** How fast the water level rises, in v-units per second. */
  speed: number;
  /** Amplitude of the ripple along the water line, 0-1. */
  ripple: number;
}

export function puddles(u: number, v: number, t: number, p: PuddlesParams): Color {
  const level = Math.min(1, Math.max(0, t * p.speed));
  const rippleOffset = noise3D(u * 6, t * 0.5, 0) * p.ripple;
  const waterLine = 1 - level + rippleOffset;
  return v >= waterLine ? p.color : p.background;
}

export interface FireParams {
  /** Overall flame brightness/height, 0-1. */
  intensity: number;
  /** How fast the flame's turbulence scrolls upward, in v-units per second. */
  speed: number;
  /** Color ramp from coolest to hottest. Defaults to {@link DEFAULT_FIRE_PALETTE}. */
  palette: Palette;
}

/** The palette `fire` used before it grew a user-editable `palette` param -
 * kept as the default so existing clips/callers see no visual change. */
export const DEFAULT_FIRE_PALETTE: Palette = [
  { color: { r: 0, g: 0, b: 0 } },
  { color: { r: 128, g: 0, b: 0 } },
  { color: { r: 255, g: 80, b: 0 } },
  { color: { r: 255, g: 200, b: 0 } },
  { color: { r: 255, g: 255, b: 220 } },
];

export function fire(u: number, v: number, t: number, p: FireParams): Color {
  const n = (noise3D(u * 4, v * 3 - t * p.speed, t * 0.15) + 1) / 2;
  const heightFalloff = v; // v=1 (bottom) -> 1, v=0 (top) -> 0: flame rises from the bottom
  const heat = n * heightFalloff * p.intensity;
  return paletteLookup(p.palette, heat);
}

export interface ExplosionParams {
  origin: UV;
  color: Color;
  background: Color;
  /** How fast the shockwave's radius grows, in uv-units per second. */
  speed: number;
  /** Ring thickness, in uv-units. */
  width: number;
}

export function explosion(u: number, v: number, t: number, p: ExplosionParams): Color {
  const d = Math.hypot(u - p.origin.u, v - p.origin.v);
  const radius = t * p.speed;
  const distFromRing = Math.abs(d - radius);
  const ringIntensity = Math.max(0, 1 - distFromRing / p.width);
  const fade = Math.max(0, 1 - t * 0.3);
  return mixColor(p.background, p.color, ringIntensity * fade);
}

export interface PlasmaParams {
  palette: Palette;
  /** Spatial frequency of the noise field - higher is "busier". */
  scale: number;
  /** How fast the pattern animates, in cycles per second. */
  speed: number;
}

export function plasma(u: number, v: number, t: number, p: PlasmaParams): Color {
  const n1 = noise3D(u * p.scale, v * p.scale, t * p.speed);
  const n2 = noise3D(u * p.scale * 2 + 5.2, v * p.scale * 2 + 1.3, t * p.speed * 0.6 + 9.4);
  const combined = (n1 * 0.6 + n2 * 0.4 + 1) / 2; // fold [-1,1] down to [0,1]
  return paletteLookup(p.palette, combined);
}

export interface RipplesParams {
  color: Color;
  background: Color;
  /** Seconds between new rings spawning. */
  spawnInterval: number;
  /** How fast each ring's radius grows, in uv-units per second. */
  speed: number;
  /** Ring thickness, in uv-units. */
  width: number;
  /** "fixed" - every ring shares `origin`. "random" - each ring spawns at
   * its own pseudo-random origin, hashed from `seed` + spawn index. */
  originMode: "fixed" | "random";
  origin: UV;
  seed: number;
}

// Generous bound on how far a ring can travel before it's fully off-model
// in every direction, so ripples are drawn for exactly as long as they
// could still be visible and no longer.
const RIPPLE_MAX_RADIUS = 1.5;

export function ripples(u: number, v: number, t: number, p: RipplesParams): Color {
  if (p.spawnInterval <= 0) return p.background;

  const lookback = RIPPLE_MAX_RADIUS / Math.max(p.speed, 1e-6);
  const firstBucket = Math.max(0, Math.floor((t - lookback) / p.spawnInterval));
  const lastBucket = Math.floor(t / p.spawnInterval);

  let best = 0;
  for (let bucket = firstBucket; bucket <= lastBucket; bucket++) {
    const spawnTime = bucket * p.spawnInterval;
    const age = t - spawnTime;
    if (age < 0) continue;

    const origin =
      p.originMode === "random"
        ? (() => {
            const rand = mulberry32(hashSeed(p.seed, bucket));
            return { u: rand(), v: rand() };
          })()
        : p.origin;

    const radius = age * p.speed;
    const d = Math.hypot(u - origin.u, v - origin.v);
    const distFromRing = Math.abs(d - radius);
    const intensity = Math.max(0, 1 - distFromRing / p.width);
    if (intensity > best) best = intensity;
  }

  return mixColor(p.background, p.color, best);
}

export interface TwinkleParams {
  color: Color;
  background: Color;
  /** 0-1: proportion of the model lit at any instant. */
  density: number;
  /** How many times per second the flicker pattern changes. */
  rate: number;
}

export function twinkle(u: number, v: number, t: number, p: TwinkleParams): Color {
  const generation = Math.floor(t * p.rate);
  // High spatial frequency + an irrational per-generation z-step so
  // consecutive generations are decorrelated rather than smoothly drifting.
  const n = noise3D(u * 37.1, v * 37.1, generation * 0.6180339887);
  const threshold = 1 - p.density * 2;
  return n > threshold ? p.color : p.background;
}

export interface SpiralParams {
  palette: Palette;
  /** Number of spokes/arms. */
  armCount: number;
  /** Rotation speed, in revolutions per second. Negative reverses direction. */
  speed: number;
  /** 0-1: how much arms fade out toward the edge; 0 = no falloff. */
  radialFalloff: number;
}

// Distance from center (0.5,0.5) to a corner - the largest radius that
// still falls within the unit square, used to normalize radialFalloff.
const SPIRAL_MAX_RADIUS = Math.SQRT1_2;

export function spiral(u: number, v: number, t: number, p: SpiralParams): Color {
  const du = u - 0.5;
  const dv = v - 0.5;
  const angle = Math.atan2(dv, du);
  const radius = Math.hypot(du, dv);

  const wave = (Math.sin(angle * p.armCount + t * p.speed * 2 * Math.PI) + 1) / 2;
  const falloff = 1 - p.radialFalloff * Math.min(1, radius / SPIRAL_MAX_RADIUS);
  const value = wave * Math.max(0, falloff);

  return paletteLookup(p.palette, value);
}

export interface BarsParams {
  color: Color;
  background: Color;
  axis: "u" | "v";
  /** Number of repeating bars; 1 behaves as a single wipe edge (curtain). */
  count: number;
  /** Edge softness, 0-0.5: 0 is a hard cut, 0.5 blends the whole cycle. */
  softness: number;
  /** How fast the pattern sweeps, in cycles per second. */
  speed: number;
  direction: 1 | -1;
}

function fract(x: number): number {
  return x - Math.floor(x);
}

export function bars(u: number, v: number, t: number, p: BarsParams): Color {
  const coord = p.axis === "u" ? u : v;
  const phase = fract(coord * p.count + t * p.speed * p.direction);
  const softness = Math.max(0.001, Math.min(0.5, p.softness));

  // "On" for the first half of each cycle, "off" for the second, with a
  // soft-edged blend of width `softness` at both the on->off and the
  // wraparound off->on (1.0/0.0) transitions.
  let onAmount: number;
  if (phase < 0.5 - softness) {
    onAmount = 1;
  } else if (phase < 0.5 + softness) {
    onAmount = 1 - (phase - (0.5 - softness)) / (2 * softness);
  } else if (phase < 1 - softness) {
    onAmount = 0;
  } else {
    onAmount = (phase - (1 - softness)) / (2 * softness);
  }

  return mixColor(p.background, p.color, onAmount);
}

export interface MeteorsParams {
  color: Color;
  background: Color;
  /** Seconds between new meteors spawning. */
  spawnInterval: number;
  /** Direction of travel (normalized internally - only the ratio matters). */
  direction: UV;
  /** uv-units per second. */
  speed: number;
  /** How long each meteor's trail persists, in seconds. */
  trailDuration: number;
  /** Trail width, in uv-units. */
  width: number;
  seed: number;
}

export function meteors(u: number, v: number, t: number, p: MeteorsParams): Color {
  const dirLen = Math.hypot(p.direction.u, p.direction.v) || 1;
  const dirU = p.direction.u / dirLen;
  const dirV = p.direction.v / dirLen;
  // Perpendicular to the travel direction, for spreading spawn origins
  // across the model regardless of which way it's traveling.
  const perpU = -dirV;
  const perpV = dirU;

  const particles = spawnedParticles(
    t,
    p.spawnInterval,
    p.trailDuration,
    p.seed,
    (spawnTime, rand) => {
      const jitter = (rand() - 0.5) * 1.6;
      return {
        spawnTime,
        origin: {
          u: 0.5 - dirU * 0.8 + perpU * jitter,
          v: 0.5 - dirV * 0.8 + perpV * jitter,
        },
        velocity: { u: dirU * p.speed, v: dirV * p.speed },
        seed: rand(),
      };
    },
  );

  let best = 0;
  for (const particle of particles) {
    const brightness = particleTrailBrightness(particle, u, v, t, {
      trailDuration: p.trailDuration,
      width: p.width,
    });
    if (brightness > best) best = brightness;
  }

  return mixColor(p.background, p.color, best);
}

/** A single frame's worth of band energy, as looked up from an
 * `AudioEnvelope` (see `#lib/audioEnvelope.ts`) - the audio-reactive
 * equivalent of the `t` every noise-based effect above takes: a precomputed
 * per-frame value, not something these effects compute themselves. */
export interface BandEnergy {
  /** 0-1 normalized energy in each band at this frame. */
  bass: number;
  mid: number;
  treble: number;
}

export interface VuBarsParams {
  bassColor: Color;
  midColor: Color;
  trebleColor: Color;
  background: Color;
}

/** Divides the model into three equal segments along `u` (bass/mid/treble,
 * left to right), each filling from the bottom (`v=1`) upward in proportion
 * to that band's energy - a classic VU/spectrum bar graph. */
export function vuBars(u: number, v: number, energy: BandEnergy, p: VuBarsParams): Color {
  const segment = Math.min(2, Math.floor(u * 3));
  const bandEnergy = segment === 0 ? energy.bass : segment === 1 ? energy.mid : energy.treble;
  const color = segment === 0 ? p.bassColor : segment === 1 ? p.midColor : p.trebleColor;
  const level = 1 - Math.max(0, Math.min(1, bandEnergy));
  return v >= level ? color : p.background;
}

export interface BeatStrobeParams {
  color: Color;
  background: Color;
  /** Seconds the flash takes to fade back to `background` after a beat. */
  decay: number;
}

/** A flash that snaps to `color` on a beat and fades back to `background`
 * over `decay` seconds - `secondsSinceBeat` is the audio-reactive analogue
 * of `t`, precomputed by the caller (`evaluateLayer`/`evaluate2DClip`) by
 * scanning the envelope's beat flags backward from the current frame,
 * rather than this function knowing anything about frames/envelopes
 * itself. `Infinity` (no beat within the caller's lookback window) fades to
 * fully `background`, same as any `secondsSinceBeat > decay`. */
export function beatStrobe(
  u: number,
  v: number,
  secondsSinceBeat: number,
  p: BeatStrobeParams,
): Color {
  const fade = p.decay > 0 ? Math.max(0, 1 - secondsSinceBeat / p.decay) : 0;
  return mixColor(p.background, p.color, fade);
}

export interface SpectrumWashParams {
  palette: Palette;
  /** 0-1: how strongly bass/treble balance shifts the palette position; 0 = always the palette's midpoint. */
  sensitivity: number;
}

/** A model-wide (not spatially varying) color wash whose position along
 * `palette` shifts with the current bass/treble balance: bass-heavy toward
 * the start of the palette, treble-heavy toward the end. Takes `u`/`v` only
 * to match every other effect's call shape - the result is uniform across
 * the model at a given frame. */
export function spectrumWash(
  _u: number,
  _v: number,
  energy: BandEnergy,
  p: SpectrumWashParams,
): Color {
  const total = energy.bass + energy.mid + energy.treble;
  const balance = total > 0 ? (energy.treble - energy.bass) / total : 0; // -1 (bass-heavy) .. 1 (treble-heavy)
  const position = 0.5 + balance * 0.5 * p.sensitivity;
  return paletteLookup(p.palette, position);
}

export interface FireworksParams {
  palette: Palette;
  background: Color;
  /** Seconds between new bursts launching. */
  spawnInterval: number;
  /** Number of particles per burst. */
  particleCount: number;
  /** Initial particle speed, in uv-units per second. */
  speed: number;
  /** Downward acceleration, in uv-units per second^2 (v=1 is "down"). */
  gravity: number;
  /** How long each particle's trail persists, in seconds. */
  trailDuration: number;
  /** Trail width, in uv-units. */
  width: number;
  seed: number;
}

/**
 * Each burst's particles are, like `meteors`, closed-form: a launch time,
 * an angle/speed jittered from a per-particle-slot seeded RNG, and
 * `gravity` pulling them back down over time - no iterative physics
 * simulation. `particleCount` independent `spawnedParticles` streams (one
 * per "slot", offset via `p.seed + i * 1000003` so each slot hashes to its
 * own independent sequence) stand in for "one burst spawns N particles at
 * once", since the primitive itself only generates one particle per spawn
 * bucket.
 */
export function fireworks(u: number, v: number, t: number, p: FireworksParams): Color {
  let bestBrightness = 0;
  let bestColor = p.background;

  for (let slot = 0; slot < p.particleCount; slot++) {
    const particles = spawnedParticles(
      t,
      p.spawnInterval,
      p.trailDuration,
      p.seed + slot * 1000003,
      (spawnTime, rand) => {
        const angle = rand() * Math.PI * 2;
        const speedJitter = 0.6 + rand() * 0.4;
        const launchU = 0.2 + rand() * 0.6;
        const colorSeed = rand();
        return {
          spawnTime,
          origin: { u: launchU, v: 1 },
          velocity: {
            u: Math.cos(angle) * p.speed * speedJitter,
            v: Math.sin(angle) * p.speed * speedJitter - p.speed,
          },
          gravity: { u: 0, v: p.gravity },
          seed: colorSeed,
        };
      },
    );

    for (const particle of particles) {
      const brightness = particleTrailBrightness(particle, u, v, t, {
        trailDuration: p.trailDuration,
        width: p.width,
      });
      if (brightness > bestBrightness) {
        bestBrightness = brightness;
        bestColor = paletteLookup(p.palette, particle.seed);
      }
    }
  }

  return mixColor(p.background, bestColor, bestBrightness);
}

export interface LightningParams {
  color: Color;
  background: Color;
  /** Seconds between new strikes. */
  spawnInterval: number;
  /** How long a strike stays visible before fading, in seconds. */
  flashDuration: number;
  /** Bolt thickness, in uv-units. */
  width: number;
  /** Number of jagged segments in the main bolt. */
  segments: number;
  /** Number of branch bolts sprouting from the main bolt. */
  branchCount: number;
  seed: number;
}

/** A jagged polyline from `(startU, startV)` to `(endU, endV)`, generated
 * from `rand` - deterministic given the same RNG state, so the same strike
 * (same seed + spawn bucket) always produces the exact same bolt shape. */
function boltPath(
  rand: () => number,
  segments: number,
  startU: number,
  endU: number,
  startV: number,
  endV: number,
): UV[] {
  const points: UV[] = [];
  for (let i = 0; i <= segments; i++) {
    const frac = i / segments;
    const jitter = (rand() - 0.5) * 0.15;
    points.push({ u: lerp(startU, endU, frac) + jitter, v: lerp(startV, endV, frac) });
  }
  return points;
}

function distToSegment(px: number, py: number, a: UV, b: UV): number {
  const dx = b.u - a.u;
  const dy = b.v - a.v;
  const lengthSq = dx * dx + dy * dy;
  const rawT = lengthSq === 0 ? 0 : ((px - a.u) * dx + (py - a.v) * dy) / lengthSq;
  const t = Math.max(0, Math.min(1, rawT));
  return Math.hypot(px - (a.u + dx * t), py - (a.v + dy * t));
}

function distToPolyline(u: number, v: number, points: UV[]): number {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const d = distToSegment(u, v, points[i], points[i + 1]);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Bolts regenerate their jagged shape from `seed` + spawn bucket on every
 * evaluation rather than being cached: cheap enough to recompute (a handful
 * of `rand()` calls per strike) that caching would only add complexity for
 * no measurable benefit, and it keeps strikes exactly reproducible under
 * scrubbing like every other effect here.
 */
export function lightning(u: number, v: number, t: number, p: LightningParams): Color {
  if (p.spawnInterval <= 0) return p.background;

  const firstBucket = Math.max(0, Math.floor((t - p.flashDuration) / p.spawnInterval));
  const lastBucket = Math.floor(t / p.spawnInterval);

  let best = 0;
  for (let bucket = firstBucket; bucket <= lastBucket; bucket++) {
    const spawnTime = bucket * p.spawnInterval;
    const age = t - spawnTime;
    if (age < 0 || age > p.flashDuration) continue;

    const rand = mulberry32(hashSeed(p.seed, bucket));
    const startU = rand();
    const mainPath = boltPath(rand, Math.max(2, p.segments), startU, rand(), 0, 1);

    let minDist = distToPolyline(u, v, mainPath);
    for (let branch = 0; branch < p.branchCount; branch++) {
      const branchFromIndex = 1 + Math.floor(rand() * Math.max(1, mainPath.length - 2));
      const branchStart = mainPath[branchFromIndex];
      const branchEndU = branchStart.u + (rand() - 0.5) * 0.4;
      const branchEndV = Math.min(1, branchStart.v + rand() * 0.3);
      const branchPath = boltPath(
        rand,
        Math.max(2, Math.floor(p.segments / 2)),
        branchStart.u,
        branchEndU,
        branchStart.v,
        branchEndV,
      );
      minDist = Math.min(minDist, distToPolyline(u, v, branchPath));
    }

    const widthFade = Math.max(0, 1 - minDist / p.width);
    const flash = Math.max(0, 1 - age / p.flashDuration);
    const intensity = widthFade * flash;
    if (intensity > best) best = intensity;
  }

  return mixColor(p.background, p.color, best);
}
