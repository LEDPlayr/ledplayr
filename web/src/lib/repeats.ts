/**
 * How long an effect takes to come back to where it started, so a clip can be made a
 * length that loops perfectly.
 */
import type { Dimension } from "#lib/effects.js";

import { loadedPicture } from "#lib/pictureEffect.js";

/** How an effect goes on in time */
export type Repeats =
  /** Comes round every so many seconds, at speed 1 */
  | { kind: "every"; seconds: number }
  /** Moves a light along each frame at speed 1, so comes round after as many frames as
   * there are lights */
  | { kind: "lights" }
  | { kind: "still" }
  | { kind: "random" }
  /** Changes over the clip, or happens once at the start */
  | { kind: "once" }
  | { kind: "music" };

const RANDOM = new Set([
  "twinkle",
  "sparkle",
  "random_colours",
  "meteors",
  "rain",
  "puddles",
  "fire",
  "plasma",
  "lightning",
  "fireworks",
]);
const MUSIC = new Set(["level_meter", "spectrum_wash", "beat_strobe", "beat_sparkle"]);

const every = (seconds: number): Repeats =>
  seconds > 0 && Number.isFinite(seconds) ? { kind: "every", seconds } : { kind: "still" };

/** How an effect with these settings goes on, or `undefined` for one that isn't known */
export function repeatsOf(
  effect: string,
  dimension: Dimension,
  p: Record<string, unknown>,
): Repeats | undefined {
  if (RANDOM.has(effect)) return { kind: "random" };
  if (MUSIC.has(effect)) return { kind: "music" };
  const num = (key: string) => (typeof p[key] === "number" ? (p[key] as number) : 0);
  switch (effect) {
    case "solid":
      return { kind: "still" };
    case "fade":
    case "explosion":
      return { kind: "once" };
    case "ripples":
      // In 2D they start at random, in 3D there's one
      return dimension === "2d" ? { kind: "random" } : { kind: "once" };
    case "strobe":
      return every(1 / num("rate"));
    case "colour_wash":
      return every(num("period"));
    case "bars":
    case "spiral":
      return { kind: "every", seconds: 1 };
    case "stripes": {
      // A stripe a second, so round when every colour has passed
      const colors = Array.isArray(p.colors) ? p.colors.length : 0;
      return colors <= 1 ? { kind: "still" } : every(colors / Math.abs(num("movement")));
    }
    case "chase":
      return { kind: "lights" };
    case "pattern":
      return p.moving ? { kind: "lights" } : { kind: "still" };
    // It follows the words of the song
    case "face":
      return { kind: "once" };
    case "picture": {
      if (num("scroll") !== 0) return undefined;
      const after = p.after ?? "loop";
      const picture = typeof p.picture === "string" ? loadedPicture(p.picture) : undefined;
      if (!picture) return undefined;
      const total = picture.picture.durations_ms.reduce((a, b) => a + b, 0) / 1000;
      if (picture.picture.durations_ms.length <= 1) return { kind: "still" };
      return after === "loop" ? every(total) : { kind: "once" };
    }
  }
  return undefined;
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** What a clip of an effect does in time, in frames */
export interface Loop {
  text: string;
  /** Frames a perfect loop takes, if there is one */
  frames?: number;
}

const round = (n: number) => Number(n.toFixed(2));

/**
 * In words, how a clip of `speed` repeats, with the length of a perfect loop. `lights` is
 * how many lights each wire it runs along has.
 */
export function describeRepeats(
  repeats: Repeats | undefined,
  speed: number,
  stepTimeMs: number,
  lights: number[] = [],
): Loop | undefined {
  if (!repeats) return undefined;
  switch (repeats.kind) {
    case "still":
      return { text: "Doesn't change, so it loops at any length." };
    case "random":
      return { text: "Random, so it never repeats exactly." };
    case "once":
      return { text: "Doesn't repeat." };
    case "music":
      return { text: "Follows the music." };
  }
  if (speed === 0) return { text: "Doesn't change at speed 0, so it loops at any length." };
  let frames: number;
  if (repeats.kind === "lights") {
    const counts = lights.filter((n) => n > 0);
    if (counts.length === 0) return { text: "Comes round after a frame for each light." };
    frames = counts.reduce((a, b) => (a * b) / gcd(a, b)) / Math.abs(speed);
  } else {
    frames = (repeats.seconds * 1000) / stepTimeMs / Math.abs(speed);
  }
  const seconds = round((frames * stepTimeMs) / 1000);
  // The fewest times round that's a whole number of frames
  for (let times = 1; times <= 100; times++) {
    const total = frames * times;
    if (Math.abs(total - Math.round(total)) < 1e-6 && Math.round(total) > 0) {
      const whole = Math.round(total);
      if (times === 1)
        return { text: `Repeats every ${whole} frames (${seconds} s).`, frames: whole };
      return {
        text: `Repeats every ${round(frames)} frames (${seconds} s). ${times} times round is exactly ${whole} frames.`,
        frames: whole,
      };
    }
  }
  return {
    text: `Repeats every ${round(frames)} frames (${seconds} s), which never comes to a whole number of frames.`,
  };
}
