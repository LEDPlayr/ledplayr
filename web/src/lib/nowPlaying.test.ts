import type { NowPlaying } from "#lib/client/index.js";

import { expect, it } from "vitest";

import {
  describeNow,
  describeShow,
  describeWhen,
  elapsedSince,
  formatDuration,
  sequenceName,
  timeOf,
} from "#lib/nowPlaying.js";

const playing = (p: Partial<NowPlaying> = {}): NowPlaying => ({
  status: "scheduler",
  playlist: "Evening",
  sequence: "Jingle Bells",
  elapsed_ms: 61250,
  duration_ms: 184000,
  loop_number: 2,
  loop_count: 3,
  until: "22:00",
  today: "2026-12-12",
  upcoming: [],
  ...p,
});

const idle = (status: NowPlaying["status"]): NowPlaying => ({
  status,
  today: "2026-12-12",
  upcoming: [],
});

it("says what the player is doing", () => {
  expect(describeNow(playing())).toEqual({
    headline: "Jingle Bells",
    details: ["From the Evening playlist, until 22:00", "Round 2 of 3"],
  });
  expect(describeNow(playing({ loop_count: null })).details[1]).toBe("Round 2, repeating");
  expect(describeNow(playing({ loop_count: null, until: null })).details[1]).toBe(
    "Round 2, repeating until it's stopped",
  );
  // A playlist that plays once doesn't count
  expect(describeNow(playing({ loop_count: 1, until: null })).details).toEqual([
    "From the Evening playlist",
  ]);
  // A sequence by itself
  expect(describeNow(playing({ status: "sequence", playlist: null })).details).toEqual([]);
  expect(describeNow(playing({ sequence: "Jingle Bells.fseq" })).headline).toBe("Jingle Bells");
  expect(describeNow(idle("stopped")).headline).toBe("Stopped");
  expect(describeNow(idle("testing")).headline).toBe("Testing the lights");
  expect(describeNow(idle("scheduler")).headline).toBe("Waiting for the next show");
});

it("moves on by itself between updates, but not past the end", () => {
  expect(elapsedSince(playing(), 1000)).toBe(62250);
  expect(elapsedSince(playing(), 10_000_000)).toBe(184000);
  expect(elapsedSince(idle("stopped"), 1000)).toBeUndefined();
});

it("shows minutes and seconds", () => {
  expect(formatDuration(61250)).toBe("1:01");
  expect(formatDuration(184000)).toBe("3:04");
  expect(formatDuration(-5)).toBe("0:00");
});

it("says when a show starts, from the player's today", () => {
  // 12 December 2026 is a Saturday
  expect(describeWhen("2026-12-12T17:00", "2026-12-12")).toBe("17:00");
  expect(describeWhen("2026-12-13T17:00", "2026-12-12")).toBe("Tomorrow at 17:00");
  expect(describeWhen("2026-12-18T18:00", "2026-12-12")).toBe("Friday at 18:00");
  expect(describeWhen("2026-12-19T18:00", "2026-12-12")).toBe("Saturday 19 December at 18:00");
  // Over the end of the year, and across a change of the clocks
  expect(describeWhen("2027-01-01T17:00", "2026-12-31")).toBe("Tomorrow at 17:00");
  expect(describeWhen("2027-03-29T17:00", "2027-03-27")).toBe("Monday at 17:00");
  // From the end of one month into the next
  expect(describeWhen("2026-12-01T17:00", "2026-11-30")).toBe("Tomorrow at 17:00");
  expect(timeOf("2026-12-12T22:00")).toBe("22:00");
  expect(sequenceName("Silent Night.fseq")).toBe("Silent Night");
  expect(describeShow({ schedule: "Evening", playlist: "Christmas" })).toBe(
    "Evening, playing Christmas",
  );
  expect(describeShow({ schedule: "Bluey", playlist: "Bluey" })).toBe("Bluey");
});
