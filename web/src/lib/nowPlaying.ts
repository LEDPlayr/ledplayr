/** What the player is doing, in words, for the home page */
import type { NowPlaying } from "#lib/client/index.js";

/** Minutes and seconds, like `3:04` */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** How far into the sequence the player is `sinceMs` after `now` was received. The page
 * moves on by itself between updates, so it uses its own clock, not the player's. */
export function elapsedSince(now: NowPlaying, sinceMs: number): number | undefined {
  if (now.elapsed_ms == null || now.duration_ms == null) return undefined;
  return Math.min(now.duration_ms, now.elapsed_ms + Math.max(0, sinceMs));
}

export interface Described {
  /** What it's doing, or the sequence's name */
  headline: string;
  /** Where the sequence is from, and for how long */
  details: string[];
}

export function describeNow(now: NowPlaying): Described {
  if (now.status === "stopped") return { headline: "Stopped", details: [] };
  if (now.status === "testing") return { headline: "Testing the lights", details: [] };
  if (!now.sequence) {
    return {
      headline: now.status === "scheduler" ? "Waiting for the next show" : "Starting",
      details: [],
    };
  }
  const details: string[] = [];
  if (now.playlist) {
    details.push(`From the ${now.playlist} playlist${now.until ? `, until ${now.until}` : ""}`);
    if (now.loop_count == null)
      details.push(`Round ${now.loop_number}, repeating until it's stopped`);
    else if (now.loop_count > 1) details.push(`Round ${now.loop_number} of ${now.loop_count}`);
  }
  // Sequences are kept as files, but the name is what matters
  return { headline: now.sequence.replace(/\.fseq$/i, ""), details };
}
