/**
 * Seeded PRNG shared by every deterministic-per-frame module (`effects2d.ts`'s
 * noise field, `particles.ts`'s spawn hashing, `audioEnvelope.ts` has no need
 * of it) so results are fully reproducible across reloads and between the
 * live preview and the headless bake render - not just within one session.
 */
export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Combines a base seed and an integer "bucket" (e.g. a spawn-interval
 * index) into a single 32-bit int suitable for seeding {@link mulberry32} -
 * simple integer mixing, not cryptographic. Used anywhere a spawn event
 * needs its own independent, reproducible random stream derived from one
 * effect-level seed. */
export function hashSeed(seed: number, bucket: number): number {
  let h = (seed ^ (bucket * 0x9e3779b9)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A 32-bit number for some text, such as an ID - FNV-1a, not cryptographic */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  }
  return h >>> 0;
}
