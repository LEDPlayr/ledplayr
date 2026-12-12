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
    // A schedule's end is said above, so it's only "until it's stopped" without one
    if (now.loop_count == null)
      details.push(
        `Round ${now.loop_number}, repeating${now.until ? "" : " until it's stopped"}`,
      );
    else if (now.loop_count > 1) details.push(`Round ${now.loop_number} of ${now.loop_count}`);
  }
  // Sequences are kept as files, but the name is what matters
  return { headline: sequenceName(now.sequence), details };
}

/** A sequence's name, without the `.fseq` it's kept as */
export function sequenceName(file: string): string {
  return file.replace(/\.fseq$/i, "");
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** A date like `2026-12-12`, as days since 1970, ignoring time zones */
function dayNumber(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  // Months count from 0
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

/**
 * When a show starts, from `today`, both on the player's clock: `17:00` today,
 * `Tomorrow at 17:00`, `Friday at 17:00` within the week, or with the date further off.
 */
export function describeWhen(start: string, today: string): string {
  const [date, time] = start.split("T");
  const days = dayNumber(date) - dayNumber(today);
  if (days <= 0) return time;
  if (days === 1) return `Tomorrow at ${time}`;
  const [, month, day] = date.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(dayNumber(date) * 86_400_000).getUTCDay()];
  if (days < 7) return `${weekday} at ${time}`;
  return `${weekday} ${day} ${MONTHS[month - 1]} at ${time}`;
}

/** Just the time of day of a show's start or end */
export const timeOf = (at: string) => at.split("T")[1] ?? at;

/** Which schedule a show is, and what it plays, without saying the same name twice */
export function describeShow(show: { schedule: string; playlist: string }): string {
  return show.schedule === show.playlist
    ? show.schedule
    : `${show.schedule}, playing ${show.playlist}`;
}
