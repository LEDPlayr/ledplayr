import type { Clip, Layer } from "#lib/sequenceProject.js";

import { expect, test } from "vitest";

import { boxSelection, clipsInBox } from "#lib/boxSelect.js";

const clip = (id: string, start: number, length: number): Clip => ({
  id,
  start_frame: start,
  length_frames: length,
  speed: 1,
  effect: {
    kind: "effect",
    effect: "solid",
    dimension: "any",
    params: {},
    projection_scene: null,
  },
});
const layer = (...clips: Clip[]): Layer => ({
  id: clips[0]?.id ?? "empty",
  target: { type: "all" },
  blend_mode: "normal",
  opacity: 100,
  clips,
});

// Rows 40 high from 100 down, at 2 pixels a frame
const rows = { top: 100, rowPx: 40, pxPerFrame: 2 };
const layers = [
  layer(clip("a", 0, 10), clip("b", 50, 10)), // y 100-140, x 0-20 and 100-120
  layer(clip("c", 20, 30)), // y 140-180, x 40-100
  layer(), // y 180-220
  layer(clip("d", 0, 100)), // y 220-260, x 0-200
];

test("a box picks the clips it touches, on the rows it crosses", () => {
  expect(clipsInBox(layers, { x0: 10, y0: 110, x1: 50, y1: 150 }, rows)).toEqual(["a", "c"]);
  // Drawn from the other corner
  expect(clipsInBox(layers, { x0: 50, y0: 150, x1: 10, y1: 110 }, rows)).toEqual(["a", "c"]);
  // All the way down
  expect(clipsInBox(layers, { x0: 0, y0: 100, x1: 500, y1: 400 }, rows)).toEqual([
    "a",
    "b",
    "c",
    "d",
  ]);
});

test("touching an edge isn't touching a clip", () => {
  // Between a and c along, and only just up to c's row
  expect(clipsInBox(layers, { x0: 20, y0: 0, x1: 40, y1: 140 }, rows)).toEqual([]);
  // Above the layers, on the audio and lyrics
  expect(clipsInBox(layers, { x0: 0, y0: 0, x1: 500, y1: 100 }, rows)).toEqual([]);
  // In the empty row
  expect(clipsInBox(layers, { x0: 0, y0: 185, x1: 500, y1: 215 }, rows)).toEqual([]);
});

test("Shift adds what's in the box, and Ctrl flips it", () => {
  expect(boxSelection(["a", "b"], ["b", "c"], "replace")).toEqual(["b", "c"]);
  expect(boxSelection(["a", "b"], ["b", "c"], "add")).toEqual(["a", "b", "c"]);
  expect(boxSelection(["a", "b"], ["b", "c"], "toggle")).toEqual(["a", "c"]);
});
