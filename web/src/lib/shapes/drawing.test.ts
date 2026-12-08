import type { Model } from "#lib/client/index.js";
import type { Drawing, Square } from "#lib/shapes/drawing.js";

import { expect, test } from "vitest";

import {
  addLights,
  copyLights,
  drawingBounds,
  layersToRoom,
  moveLights,
  removeLights,
  reorderLights,
  reverseLights,
  squaresBetween,
} from "#lib/shapes/drawing.js";
import { reshapeModel } from "#lib/shapes/reshape.js";
import { generate, scaleShape } from "#lib/shapes/shape.js";

/** Four lights in a row */
const row: Drawing = {
  type: "drawing",
  gaps: [0.1, 0.2, 0.5],
  lights: [0, 1, 2, 3].map((i) => ({ id: i, at: [i, 0, 0] })),
};
const ids = ({ lights }: Drawing) => lights.map((l) => l.id).join("");
const squares = ({ lights }: Drawing) => lights.map((l) => l.at.join()).join(" ");

test("lights are spaced by their gaps, with layers going backwards", () => {
  const shape = { ...row, lights: [{ id: 0, at: [2, 3, 1] satisfies Square }] };
  expect(generate(shape)).toEqual({ nodes: [[0.2, 0.6, -0.5]], strands: [1] });
  expect(generate(scaleShape(shape, 2)).nodes).toEqual([[0.4, 1.2, -1]]);
});

test("new lights go after the chosen one, or at the end", () => {
  const { drawing, added } = addLights(row, [[1, 1, 0]], 1);
  expect(ids(drawing)).toBe("01423");
  expect(added).toEqual([4]);
  expect(ids(addLights(row, [[1, 1, 0]], undefined).drawing)).toBe("01234");
});

test("a square can only have one light", () => {
  const { drawing, added } = addLights(
    row,
    [
      [3, 0, 0],
      [4, 0, 0],
      [4, 0, 0],
      [4, 0, 1],
    ],
    undefined,
  );
  expect(added).toHaveLength(2);
  expect(squares(drawing)).toBe("0,0,0 1,0,0 2,0,0 3,0,0 4,0,0 4,0,1");
});

test("removed lights leave no gap, and their IDs aren't reused by others", () => {
  const fewer = removeLights(row, new Set([1]));
  expect(ids(fewer)).toBe("023");
  expect(ids(addLights(fewer, [[1, 0, 0]], 0).drawing)).toBe("0423");
});

test("reversing only affects the lights chosen", () => {
  expect(ids(reverseLights(row, new Set([1, 2, 3])))).toBe("0321");
  expect(ids(reverseLights(row, new Set([0, 3])))).toBe("3120");
});

test("lights can be moved within the data order", () => {
  expect(ids(reorderLights(row, new Set([2, 3]), 0))).toBe("2301");
  expect(ids(reorderLights(row, new Set([0]), 4))).toBe("1230");
  expect(ids(reorderLights(row, new Set([0]), 2))).toBe("1023");
  // After one that's moving itself
  expect(ids(reorderLights(row, new Set([1, 2]), 2))).toBe("0123");
});

test("lights move together, but not on top of others", () => {
  expect(squares(moveLights(row, new Set([0, 1, 2, 3]), [1, 0, 0])!)).toBe(
    "1,0,0 2,0,0 3,0,0 4,0,0",
  );
  expect(moveLights(row, new Set([0]), [1, 0, 0])).toBeUndefined();
});

test("copies go at the end in the same order", () => {
  const { drawing, added } = copyLights(row, new Set([1, 2]), [0, 0, 1]);
  expect(squares(drawing)).toBe("0,0,0 1,0,0 2,0,0 3,0,0 1,0,1 2,0,1");
  expect(added).toEqual([4, 5]);
});

test("changing layer goes past any without room", () => {
  const { drawing } = addLights(row, [[1, 0, 1]], undefined);
  expect(layersToRoom(drawing, new Set([0, 1]), 1, false)).toBe(2);
  expect(layersToRoom(drawing, new Set([0, 1]), -1, false)).toBe(-1);
  expect(layersToRoom(drawing, new Set([0]), 1, false)).toBe(1);
  // The light behind would be in the way of its own copy
  expect(layersToRoom(drawing, new Set([1, 4]), 1, false)).toBe(1);
  expect(layersToRoom(drawing, new Set([1, 4]), 1, true)).toBe(2);
});

test("lines between squares have no gaps", () => {
  expect(squaresBetween([0, 0, 0], [3, 1, 0])).toEqual([
    [1, 0, 0],
    [2, 1, 0],
    [3, 1, 0],
  ]);
  expect(squaresBetween([1, 1, 0], [1, 1, 0])).toEqual([]);
});

test("bounds cover every light", () => {
  const { drawing } = addLights(row, [[-2, 5, 3]], undefined);
  expect(drawingBounds(drawing)).toEqual({ min: [-2, 0, 0], max: [3, 5, 3] });
});

test("submodels follow their lights", () => {
  const model: Model = {
    id: "a",
    name: "a",
    channels_per_node: 3,
    shape: { ...row },
    ...generate(row),
    placement: { position: [0, 0, 0], rotation: [0, 0, 0] },
    submodels: [{ id: "s", name: "Middle", nodes: [1, 2] }],
  };
  const after = (drawing: Drawing) => {
    const { model: next, affected } = reshapeModel(model, drawing);
    const [submodel] = next.submodels;
    return { nodes: "nodes" in submodel && submodel.nodes, affected: affected.length };
  };

  expect(after(addLights(row, [[0, 1, 0]], 0).drawing)).toEqual({ nodes: [2, 3], affected: 0 });
  expect(after(reverseLights(row, new Set([0, 1, 2, 3])))).toEqual({
    nodes: [1, 2],
    affected: 0,
  });
  expect(after(reorderLights(row, new Set([1]), 4))).toEqual({ nodes: [1, 3], affected: 0 });
  expect(after(moveLights(row, new Set([0, 1, 2, 3]), [1, 0, 0])!).affected).toBe(0);
  expect(after(removeLights(row, new Set([0])))).toEqual({ nodes: [0, 1], affected: 0 });
  expect(after(removeLights(row, new Set([1])))).toEqual({ nodes: [1], affected: 1 });
});
