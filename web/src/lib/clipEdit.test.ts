import type { Clip, SequenceProject } from "#lib/sequenceProject.js";

import { beforeEach, expect, test, vi } from "vitest";

import {
  addClips,
  copyClips,
  duplicateClips,
  loadClipBoard,
  placeClips,
  removeClips,
  saveClipBoard,
  shiftClips,
} from "#lib/clipEdit.js";

vi.mock("#lib/utils.js", () => {
  let id = 0;
  return { newId: () => `id${id++}` };
});

// The tests run outside a browser
const stored = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => stored.set(key, value),
  clear: () => stored.clear(),
});

const clip = (id: string, start_frame: number, length_frames: number): Clip => ({
  id,
  start_frame,
  length_frames,
  speed: 1,
  effect: {
    kind: "effect",
    effect: "solid",
    dimension: "any",
    params: { color: { r: 255, g: 0, b: 0 } },
    projection_scene: null,
  },
});

function project(...layers: Clip[][]): SequenceProject {
  return {
    version: 3,
    name: "Test",
    step_time_ms: 25,
    duration_frames: 0,
    audio_clips: [],
    lyrics: [],
    layers: layers.map((clips, i) => ({
      id: `L${i}`,
      target: { type: "all" },
      blend_mode: "normal",
      opacity: 100,
      clips,
    })),
  };
}

function ids() {
  let n = 0;
  return () => `new${++n}`;
}

const where = (p: SequenceProject) =>
  p.layers.map((l) =>
    l.clips
      .map((c) => `${c.id}@${c.start_frame}+${c.length_frames}`)
      .sort()
      .join(" "),
  );

test("copying keeps where clips are relative to each other", () => {
  const p = project([clip("a", 10, 5)], [clip("b", 0, 1)], [clip("c", 20, 5)]);
  const board = copyClips(p, ["a", "c"])!;
  expect(board.step_time_ms).toBe(25);
  expect(board.clips.map((c) => [c.layer, c.clip.start_frame])).toEqual([
    [0, 0],
    [2, 10],
  ]);
  expect(copyClips(p, ["nope"])).toBeUndefined();
});

test("pasting puts clips at the frame and layer given, with new ids", () => {
  const p = project([clip("a", 10, 5)], [], [clip("c", 20, 5)]);
  const board = copyClips(p, ["a", "c"])!;
  const placed = placeClips(p, board, 0, 100, ids());
  if (!("placement" in placed)) throw new Error(placed.error);
  expect(addClips(p, placed.placement)).toEqual(["new1", "new2"]);
  expect(where(p)).toEqual(["a@10+5 new1@100+5", "", "c@20+5 new2@110+5"]);
});

test("a pasted clip is its own, not shared with the copy", () => {
  const p = project([clip("a", 0, 5)]);
  const board = copyClips(p, ["a"])!;
  const placed = placeClips(p, board, 0, 10, ids());
  if (!("placement" in placed)) throw new Error(placed.error);
  addClips(p, placed.placement);
  p.layers[0].clips[1].speed = 3;
  expect(p.layers[0].clips[0].speed).toBe(1);
  expect(board.clips[0].clip.speed).toBe(1);
});

test("nothing is pasted over a clip, or below the last layer", () => {
  const p = project([clip("a", 10, 5)], [clip("b", 0, 1)]);
  const one = copyClips(p, ["a"])!;
  expect(placeClips(p, one, 0, 12)).toEqual({
    error: "There isn't room on layer 1: it would overlap a clip",
  });
  // Right up against it is fine
  expect("placement" in placeClips(p, one, 0, 15)).toBe(true);

  const two = copyClips(p, ["a", "b"])!;
  expect(placeClips(p, two, 1, 50)).toEqual({
    error: "There aren't enough layers below for all of the clips",
  });
});

test("pasting into a project at another frame rate keeps the timing", () => {
  const from = project([clip("a", 0, 40), clip("b", 80, 40)]);
  const board = copyClips(from, ["a", "b"])!;
  const to = project([]);
  to.step_time_ms = 50;
  const placed = placeClips(to, board, 0, 10, ids());
  if (!("placement" in placed)) throw new Error(placed.error);
  addClips(to, placed.placement);
  expect(where(to)).toEqual(["new1@10+20 new2@50+20"]);
});

test("duplicating puts the copies straight after the selection", () => {
  const p = project([clip("a", 0, 10)], [clip("b", 5, 10), clip("x", 35, 5)]);
  const placed = duplicateClips(p, ["a", "b"], ids());
  if (!("placement" in placed)) throw new Error(placed.error);
  addClips(p, placed.placement);
  expect(where(p)).toEqual(["a@0+10 new1@15+10", "b@5+10 new2@20+10 x@35+5"]);

  // Unless something's in the way
  expect(duplicateClips(p, ["new2"])).toEqual({
    error: "There isn't room on layer 2: it would overlap a clip",
  });
});

function shift(
  p: SequenceProject,
  ids: string[],
  layers: number,
  frames: number,
  copy = false,
) {
  const result = shiftClips(p, ids, layers, frames, copy, () => "copy");
  if (!("placement" in result)) return result.error;
  if (!copy) removeClips(p, ids);
  addClips(p, result.placement);
  return where(p);
}

test("clips move between layers, keeping their ids", () => {
  const p = project([clip("a", 0, 10)], [clip("b", 20, 10)]);
  expect(shift(p, ["a"], 1, 5)).toEqual(["", "a@5+10 b@20+10"]);
  // A moved clip can land where it partly was
  expect(shift(p, ["a"], 0, 3)).toEqual(["", "a@8+10 b@20+10"]);
});

test("several clips move together", () => {
  const p = project([clip("a", 0, 10)], [clip("b", 5, 10)], []);
  expect(shift(p, ["a", "b"], 1, 100)).toEqual(["", "a@100+10", "b@105+10"]);
});

test("copies dragged off the originals get new ids", () => {
  const p = project([clip("a", 0, 10)], []);
  expect(shift(p, ["a"], 1, 0, true)).toEqual(["a@0+10", "copy@0+10"]);
  // But not on top of them
  expect(shift(p, ["a"], 0, 5, true)).toBe(
    "There isn't room on layer 1: it would overlap a clip",
  );
});

test("clips can't be moved off the layers, before the start, or onto others", () => {
  const p = project([clip("a", 10, 10)], [clip("b", 0, 30)]);
  expect(shift(p, ["a"], -1, 0)).toBe("There aren't any layers above the top one");
  expect(shift(p, ["a"], 2, 0)).toBe("There aren't enough layers below for all of the clips");
  expect(shift(p, ["a"], 0, -11)).toBe("A clip would start before the beginning");
  expect(shift(p, ["a"], 1, 0)).toBe("There isn't room on layer 2: it would overlap a clip");
});

test("removing clips takes them from whichever layer they're on", () => {
  const p = project([clip("a", 0, 1), clip("b", 5, 1)], [clip("c", 0, 1)]);
  removeClips(p, ["a", "c"]);
  expect(where(p)).toEqual(["b@5+1", ""]);
});

beforeEach(() => localStorage.clear());

test("the clipboard is kept between pages", () => {
  expect(loadClipBoard()).toBeUndefined();
  const board = copyClips(project([clip("a", 0, 1)]), ["a"])!;
  saveClipBoard(board);
  expect(loadClipBoard()).toEqual(board);

  localStorage.setItem("ledplayr.clipboard", "not json");
  expect(loadClipBoard()).toBeUndefined();
});
