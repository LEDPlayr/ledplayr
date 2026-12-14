import type { Marker } from "#lib/chapters.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { expect, test, vi } from "vitest";

import { chapterFilenames, chapterFrames, chapters, frameDifference } from "#lib/chapters.js";
import { changeFrameRate } from "#lib/sequenceProject.js";

vi.mock("#lib/client/index.js", () => ({}));
vi.mock("#lib/stores.js", () => ({}));

const marker = (
  id: string,
  frame: number,
  repeat = false,
  name = id,
  times?: number,
): Marker => ({
  id,
  name,
  frame,
  repeat,
  ...(times ? { times } : {}),
});

const project = (markers?: Marker[]): SequenceProject => ({
  version: 3,
  name: "Start",
  step_time_ms: 25,
  duration_frames: 100,
  audio_clips: [],
  lyrics: [],
  layers: [],
  markers,
});

const spans = (p: SequenceProject) =>
  chapters(p).map((c) => `${c.name}:${c.start}-${c.end}${c.repeat ? " repeats" : ""}`);

test("without markers, there are no chapters", () => {
  expect(chapters(project())).toEqual([]);
  expect(chapters(project([]))).toEqual([]);
});

test("each marker starts a chapter that runs until the next, or the end", () => {
  // In any order
  const p = project([marker("Loop", 40, true), marker("Intro", 0)]);
  expect(spans(p)).toEqual(["Intro:0-40", "Loop:40-100 repeats"]);
  expect(chapters(p)[1].markerId).toBe("Loop");
});

test("a chapter can play several times in a row, unless it repeats anyway", () => {
  const p = project([
    marker("Chorus", 0, false, "Chorus", 3),
    marker("Loop", 40, true, "Loop", 3),
  ]);
  expect(chapters(p).map((c) => c.times)).toEqual([3, 1]);
  // Once, if it doesn't say
  expect(chapters(project([marker("A", 0)]))[0].times).toBe(1);
});

test("anything before the first marker plays once, as the intro", () => {
  expect(spans(project([marker("Loop", 30, true)]))).toEqual([
    "Intro:0-30",
    "Loop:30-100 repeats",
  ]);
});

test("a marker at the end has nothing to play", () => {
  expect(spans(project([marker("A", 0), marker("B", 100)]))).toEqual(["A:0-100"]);
});

test("chapters are baked as Project - Chapter, with a number after a name used twice", () => {
  const p = project([
    marker("a", 0, false, "Verse"),
    marker("b", 20, false, "Verse"),
    marker("c", 40, false, "AC/DC"),
    marker("d", 60, false, "  "),
  ]);
  expect(chapterFilenames(p.name, chapters(p))).toEqual([
    "Start - Verse.fseq",
    "Start - Verse 2.fseq",
    "Start - AC-DC.fseq",
    "Start - Chapter.fseq",
  ]);
});

test("a chapter's frames are cut from the whole project's", () => {
  // Three frames of two channels
  const frames = Uint8Array.from([1, 1, 2, 2, 3, 3]);
  expect([
    ...chapterFrames(frames, 2, { name: "", start: 1, end: 3, repeat: false, times: 1 }),
  ]).toEqual([2, 2, 3, 3]);
});

test("frames are compared by how different their lights are", () => {
  const black = { r: 0, g: 0, b: 0 };
  const white = { r: 255, g: 255, b: 255 };
  expect(frameDifference([black, white], [black, white])).toBe(0);
  expect(frameDifference([black, black], [white, white])).toBe(1);
  expect(frameDifference([black, black], [black, white])).toBe(0.5);
});

test("markers stay at the same time at another frame rate", () => {
  const p = changeFrameRate(project([marker("Loop", 40, true)]), 50);
  expect(p.markers).toEqual([marker("Loop", 20, true)]);
});
