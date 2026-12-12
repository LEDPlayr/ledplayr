import type { NowPlaying } from "#lib/client/index.js";

import { expect, it } from "vitest";

import { describeNow, elapsedSince, formatDuration } from "#lib/nowPlaying.js";

const playing = (p: Partial<NowPlaying> = {}): NowPlaying => ({
  status: "scheduler",
  playlist: "Evening",
  sequence: "Jingle Bells",
  elapsed_ms: 61250,
  duration_ms: 184000,
  loop_number: 2,
  loop_count: 3,
  until: "22:00",
  ...p,
});

it("says what the player is doing", () => {
  expect(describeNow(playing())).toEqual({
    headline: "Jingle Bells",
    details: ["From the Evening playlist, until 22:00", "Round 2 of 3"],
  });
  expect(describeNow(playing({ loop_count: null })).details[1]).toBe(
    "Round 2, repeating until it's stopped",
  );
  // A playlist that plays once doesn't count
  expect(describeNow(playing({ loop_count: 1, until: null })).details).toEqual([
    "From the Evening playlist",
  ]);
  // A sequence by itself
  expect(describeNow(playing({ status: "sequence", playlist: null })).details).toEqual([]);
  expect(describeNow(playing({ sequence: "Jingle Bells.fseq" })).headline).toBe("Jingle Bells");
  expect(describeNow({ status: "stopped" }).headline).toBe("Stopped");
  expect(describeNow({ status: "testing" }).headline).toBe("Testing the lights");
  expect(describeNow({ status: "scheduler" }).headline).toBe("Waiting for the next show");
});

it("moves on by itself between updates, but not past the end", () => {
  expect(elapsedSince(playing(), 1000)).toBe(62250);
  expect(elapsedSince(playing(), 10_000_000)).toBe(184000);
  expect(elapsedSince({ status: "stopped" }, 1000)).toBeUndefined();
});

it("shows minutes and seconds", () => {
  expect(formatDuration(61250)).toBe("1:01");
  expect(formatDuration(184000)).toBe("3:04");
  expect(formatDuration(-5)).toBe("0:00");
});
