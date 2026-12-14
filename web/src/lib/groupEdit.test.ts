import type { Clip, Layer, SequenceProject } from "#lib/sequenceProject.js";

import { expect, test, vi } from "vitest";

import {
  alignToFrame,
  before,
  describeAligned,
  duplicateLayer,
  edgeRange,
  moveEdge,
  moveRange,
} from "#lib/groupEdit.js";

vi.mock("#lib/client/index.js", () => ({}));
vi.mock("#lib/stores.js", () => ({}));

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
const layer = (id: string, ...clips: Clip[]): Layer => ({
  id,
  target: { type: "all" },
  blend_mode: "normal",
  opacity: 100,
  clips,
});
const spans = (l: Layer) => l.clips.map((c) => `${c.id}:${c.start_frame}+${c.length_frames}`);

// One: a 10-20, b 30-40, c 60-70. Two: d 5-15.
const layers = () => [
  layer("one", clip("a", 10, 10), clip("b", 30, 10), clip("c", 60, 10)),
  layer("two", clip("d", 5, 10)),
];

test("clips moved together go as far as the nearest that isn't", () => {
  // b alone: back to a's end, on to c's start
  expect(moveRange(layers(), ["b"])).toEqual({ min: -10, max: 20 });
  // b and d: d stops at the start first
  expect(moveRange(layers(), ["b", "d"])).toEqual({ min: -5, max: 20 });
  // a and c, with b between them not moving
  expect(moveRange(layers(), ["a", "c"])).toEqual({ min: -10, max: 10 });
  // Nothing after: as far as it likes
  expect(moveRange(layers(), ["c"]).max).toBe(Infinity);
});

test("the same end of each clip goes as far as all of them can", () => {
  // Ends: a up to b, b up to c; down to a frame long
  expect(edgeRange(layers(), ["a", "b"], "end")).toEqual({ min: -9, max: 10 });
  // Starts: b back to a, d back to 0, and on to a frame long
  expect(edgeRange(layers(), ["b", "d"], "start")).toEqual({ min: -5, max: 9 });
  // With b also selected, a's end still stops at b, which keeps its start
  expect(edgeRange(layers(), ["a"], "end").max).toBe(10);
});

test("moving a start keeps an imported clip's frames where they were", () => {
  const imported: Clip = {
    ...clip("i", 100, 40),
    speed: 2,
    effect: { kind: "imported", sequence: "x.fseq", offset_ms: 1000 },
  };
  const was = before(imported);
  moveEdge(imported, was, "start", 10, 25);
  expect([imported.start_frame, imported.length_frames]).toEqual([110, 30]);
  expect(imported.effect.kind === "imported" && imported.effect.offset_ms).toBe(1500);
  moveEdge(imported, was, "end", -5, 25);
  expect(imported.length_frames).toBe(35);
});

test("starting clips at the playhead leaves alone the ones that can't", () => {
  const ls = layers();
  // At 25: b can start there (after a), d can't (it ends at 15), a can't (it ends at 20)
  const result = alignToFrame(ls, ["a", "b", "d"], 25, "start", 25);
  expect(result).toEqual({ moved: 1, tooShort: 2, blocked: 0 });
  expect(spans(ls[0])).toEqual(["a:10+10", "b:25+15", "c:60+10"]);
  expect(describeAligned(result, "start")).toBe(
    "Started 1 clip at the playhead. Left alone: 2 clips end before the playhead.",
  );
});

test("ending clips at the playhead won't overlap the next", () => {
  const ls = layers();
  // At 50: a would cover b, so stays; b and d end there
  const result = alignToFrame(ls, ["a", "b", "d"], 50, "end", 25);
  expect(result).toEqual({ moved: 2, tooShort: 0, blocked: 1 });
  expect(spans(ls[0])).toEqual(["a:10+10", "b:30+20", "c:60+10"]);
  expect(spans(ls[1])).toEqual(["d:5+45"]);
  expect(describeAligned(result, "end")).toBe(
    "Ended 2 clips at the playhead. Left alone: 1 clip would overlap another clip.",
  );
  expect(describeAligned({ moved: 0, tooShort: 0, blocked: 0 }, "end")).toBe(
    "Nothing changed.",
  );
});

test("a duplicated layer goes straight below, with copies of its clips", () => {
  const project = { layers: layers() } as SequenceProject;
  let n = 0;
  const id = duplicateLayer(project, "one", () => `new${++n}`);
  expect(id).toBe("new1");
  expect(project.layers.map((l) => l.id)).toEqual(["one", "new1", "two"]);
  expect(spans(project.layers[1])).toEqual(["new2:10+10", "new3:30+10", "new4:60+10"]);
  // Changing the copy leaves the original alone
  project.layers[1].clips[0].start_frame = 0;
  expect(project.layers[0].clips[0].start_frame).toBe(10);
  expect(duplicateLayer(project, "missing")).toBeUndefined();
});
