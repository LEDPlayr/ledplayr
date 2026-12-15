import type { Model } from "#lib/client/index.js";
import type { Path, Point } from "#lib/shapes/path.js";

import { expect, test } from "vitest";

import {
  extendPath,
  MAX_LIGHTS,
  newLine,
  pathOf,
  toModel,
  toWorld,
  tracedLine,
} from "#lib/tracing.js";

const line = (points: Point[], lights: number): Path => ({
  type: "path",
  points,
  closed: false,
  smooth: false,
  lights,
  reverse: false,
});

/** A model with `shape`, put at `position` and turned by `rotation`, in radians */
const model = (shape: Path | null, position: Point, rotation: Point): Model => ({
  id: "m",
  name: "Traced line",
  channels_per_node: 3,
  nodes: [],
  strands: [],
  placement: { position, rotation },
  shape: shape as Model["shape"],
  submodels: [],
});

const close = (got: Point, want: Point) =>
  got.forEach((v, i) => expect(v).toBeCloseTo(want[i], 6));

// Moved, and turned a quarter to the left, so its +X points along the world's -Z
const turned = model(
  line(
    [
      [0, 0, 0],
      [1, 0, 0],
    ],
    26,
  ),
  [2, 1, 0],
  [0, Math.PI / 2, 0],
);

test("a point goes to the world and back", () => {
  const m = model(null, [1.5, -2, 3], [0.3, 1.1, -0.7]);
  for (const point of [
    [0, 0, 0],
    [1, 2, 3],
    [-0.25, 4, -1.5],
  ] as Point[]) {
    close(toModel(m, toWorld(m, point)), point);
  }
});

test("a turned and moved model's points are where they look", () => {
  close(toWorld(turned, [1, 0, 0]), [2, 1, -1]);
  close(toModel(turned, [2, 1, -2]), [2, 0, 0]);
});

test("a new line starts at its first point, with lights 4cm apart", () => {
  const made = newLine([
    [1, 2, 3],
    [1, 2, 4],
  ])!;
  expect(made.position).toEqual([1, 2, 3]);
  expect(made.shape.points).toEqual([
    [0, 0, 0],
    [0, 0, 1],
  ]);
  // A light at each end, and one every 4cm between
  expect(made.shape.lights).toBe(26);
});

test("a line needs two points", () => {
  expect(newLine([[1, 2, 3]])).toBeUndefined();
});

test("a very long line has as many lights as it can", () => {
  const made = newLine([
    [0, 0, 0],
    [1000, 0, 0],
  ])!;
  expect(made.shape.lights).toBe(MAX_LIGHTS);
});

test("tracing on from a turned model carries on from its last point", () => {
  const shown = tracedLine(turned, [[2, 1, -2]]);
  close(shown[0], [2, 1, -1]);
  expect(shown[1]).toEqual([2, 1, -2]);
  // A new line shows only what's been clicked
  expect(tracedLine(undefined, [[2, 1, -2]])).toEqual([[2, 1, -2]]);
});

test("more of a turned model's line is in its own space, with its lights as far apart", () => {
  const next = extendPath(turned, pathOf(turned)!, [[2, 1, -2]]);
  expect(next.points).toEqual([
    [0, 0, 0],
    [1, 0, 0],
    [2, 0, 0],
  ]);
  // Twice as long, still 4cm apart
  expect(next.lights).toBe(51);
});

test("more of a line with one light spaces them as a new line", () => {
  const one = model(
    line(
      [
        [0, 0, 0],
        [0.5, 0, 0],
      ],
      1,
    ),
    [0, 0, 0],
    [0, 0, 0],
  );
  expect(extendPath(one, pathOf(one)!, [[1, 0, 0]]).lights).toBe(26);
});

test("only a line can be traced on from", () => {
  expect(pathOf(model(null, [0, 0, 0], [0, 0, 0]))).toBeUndefined();
  expect(pathOf(turned)?.type).toBe("path");
});
