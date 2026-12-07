import type { UV } from "#lib/projection.js";

import { hashSeed, mulberry32 } from "#lib/rng.js";

/**
 * A single deterministic particle: fully described by its spawn time and a
 * closed-form path, so its position/trail at any query time `t` can be
 * computed directly - no simulation, no dependency on any earlier frame
 * having been evaluated. This is what lets particle-based effects (Meteors,
 * Fireworks, Lightning) keep the same "any frame evaluates directly"
 * property as every noise-based effect in `#lib/effects2d.ts`.
 */
export interface Particle {
  /** Absolute spawn time, in the same seconds-since-clip-start clock as every effect's `t`. */
  spawnTime: number;
  origin: UV;
  /** uv-units per second. */
  velocity: UV;
  /** uv-units per second^2, applied on top of `velocity` after spawn. Omit
   * for a straight-line particle (e.g. Meteors); set for an arcing particle
   * (e.g. Fireworks). */
  gravity?: UV;
  /** Opaque per-particle randomness (color/spread jitter, etc.) - callers
   * interpret this however they like; unused by the position/trail math. */
  seed: number;
}

/** `p`'s position at absolute time `t` (clamped to not run before spawn). */
function particlePosition(p: Particle, t: number): UV {
  const age = Math.max(0, t - p.spawnTime);
  const gu = p.gravity?.u ?? 0;
  const gv = p.gravity?.v ?? 0;
  return {
    u: p.origin.u + p.velocity.u * age + 0.5 * gu * age * age,
    v: p.origin.v + p.velocity.v * age + 0.5 * gv * age * age,
  };
}

export interface TrailParams {
  /** How long the trail persists behind the head, in seconds. */
  trailDuration: number;
  /** Perpendicular distance (uv-units) within which a pixel is considered "on" the trail. */
  width: number;
}

const PARABOLA_SAMPLES = 24;

/**
 * Finds the point along `particle`'s path (at some age in `[0, maxAge]`)
 * closest to `(u, v)`, and how long ago (in seconds) the particle was at
 * that point.
 *
 * For a straight-line particle (no `gravity`) this is an exact vector
 * projection onto the ray from `origin` along `velocity`, clamped to the
 * valid age range - no sampling involved. For an arcing particle (gravity
 * set), there's no closed-form nearest point on a parabola, so this falls
 * back to a small fixed number of analytic position samples along the
 * known trajectory and takes the closest. That's still a pure function of
 * `(u, v, maxAge)` with no dependency on previously computed frames - just
 * a bounded amount of extra math per pixel, not a replay of prior frames.
 */
function closestPointAge(
  particle: Particle,
  u: number,
  v: number,
  maxAge: number,
): { pointAge: number; distance: number } | null {
  if (maxAge < 0) return null;

  if (!particle.gravity) {
    const speedSq = particle.velocity.u ** 2 + particle.velocity.v ** 2;
    if (speedSq === 0) {
      return {
        pointAge: 0,
        distance: Math.hypot(u - particle.origin.u, v - particle.origin.v),
      };
    }
    const dx = u - particle.origin.u;
    const dy = v - particle.origin.v;
    const rawAge = (dx * particle.velocity.u + dy * particle.velocity.v) / speedSq;
    const pointAge = Math.max(0, Math.min(maxAge, rawAge));
    const pos = particlePosition(particle, particle.spawnTime + pointAge);
    return { pointAge, distance: Math.hypot(u - pos.u, v - pos.v) };
  }

  let best: { pointAge: number; distance: number } | null = null;
  for (let i = 0; i <= PARABOLA_SAMPLES; i++) {
    const pointAge = (i / PARABOLA_SAMPLES) * maxAge;
    const pos = particlePosition(particle, particle.spawnTime + pointAge);
    const distance = Math.hypot(u - pos.u, v - pos.v);
    if (!best || distance < best.distance) {
      best = { pointAge, distance };
    }
  }
  return best;
}

/**
 * 0-1 brightness contribution of `particle`'s trail at pixel `(u, v)` and
 * query time `t`: 0 if the pixel is outside the trail's width or the head
 * hasn't reached/has long passed this point, fading linearly with both
 * perpendicular distance and time-since-passed otherwise.
 */
export function particleTrailBrightness(
  particle: Particle,
  u: number,
  v: number,
  t: number,
  trail: TrailParams,
): number {
  const age = t - particle.spawnTime;
  if (age < 0) return 0;

  const closest = closestPointAge(particle, u, v, age);
  if (closest === null) return 0;

  const timeSincePassed = age - closest.pointAge;
  if (timeSincePassed < 0 || timeSincePassed > trail.trailDuration) return 0;

  const trailFade = 1 - timeSincePassed / trail.trailDuration;
  const widthFade = Math.max(0, 1 - closest.distance / trail.width);
  return trailFade * widthFade;
}

/**
 * Deterministically derives the set of particles that could be visible at
 * time `t`, by hashing every spawn "bucket" (an interval of `spawnInterval`
 * seconds) in `[t - lookback, t]` into its own seeded RNG and handing it to
 * `factory` to build that bucket's particle. Because the bucket index and
 * `seed` alone determine the hash, re-evaluating at any `t` - including
 * jumping directly to it without evaluating any preceding frame -
 * reproduces exactly the same particle set every time.
 */
export function spawnedParticles(
  t: number,
  spawnInterval: number,
  lookback: number,
  seed: number,
  factory: (spawnTime: number, rand: () => number) => Particle,
): Particle[] {
  if (spawnInterval <= 0) return [];

  const firstBucket = Math.max(0, Math.floor((t - lookback) / spawnInterval));
  const lastBucket = Math.floor(t / spawnInterval);

  const particles: Particle[] = [];
  for (let bucket = firstBucket; bucket <= lastBucket; bucket++) {
    const rand = mulberry32(hashSeed(seed, bucket));
    particles.push(factory(bucket * spawnInterval, rand));
  }
  return particles;
}
