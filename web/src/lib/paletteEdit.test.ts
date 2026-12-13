import { expect, test } from "vitest";

import {
  addStop,
  clampPosition,
  paletteCss,
  setPosition,
  spaceEvenly,
  swapColors,
} from "#lib/paletteEdit.js";

const RED = { r: 255, g: 0, b: 0 };
const GREEN = { r: 0, g: 255, b: 0 };
const BLUE = { r: 0, g: 0, b: 255 };

const stops = () => [
  { color: RED, position: 0.1 },
  { color: GREEN, position: 0.4 },
  { color: BLUE, position: 0.9 },
];

test("a stop stops at its neighbours instead of passing them", () => {
  expect(clampPosition(stops(), 1, 0.95)).toBe(0.9);
  expect(clampPosition(stops(), 1, 0.05)).toBe(0.1);
  expect(clampPosition(stops(), 1, 0.5)).toBe(0.5);
  // The ends go as far as 0 and 1
  expect(clampPosition(stops(), 0, -1)).toBe(0);
  expect(clampPosition(stops(), 2, 2)).toBe(1);

  const moved = setPosition(stops(), 1, 0.99);
  expect(moved.map((s) => s.color)).toEqual([RED, GREEN, BLUE]);
  expect(moved.map((s) => s.position)).toEqual([0.1, 0.9, 0.9]);
});

test("swapping colours leaves the stops where they were", () => {
  const swapped = swapColors(stops(), 0, 1);
  expect(swapped.map((s) => s.color)).toEqual([GREEN, RED, BLUE]);
  expect(swapped.map((s) => s.position)).toEqual([0.1, 0.4, 0.9]);
  expect(swapColors(stops(), 2, 3)).toEqual(stops());
});

test("spacing evenly keeps the order", () => {
  const even = spaceEvenly([...stops(), { color: RED, position: 1 }]);
  expect(even.map((s) => s.position)).toEqual([0, 1 / 3, 2 / 3, 1]);
  expect(even.map((s) => s.color)).toEqual([RED, GREEN, BLUE, RED]);
});

test("a new stop goes in the widest gap, in the colour already there", () => {
  const added = addStop(stops());
  // 0.4 to 0.9 is the widest
  expect(added.map((s) => s.position)).toEqual([0.1, 0.4, 0.65, 0.9]);
  expect(added[2].color).toEqual({ r: 0, g: 128, b: 128 });

  // Before the first stop, if that's the widest
  const late = addStop([
    { color: RED, position: 0.8 },
    { color: BLUE, position: 1 },
  ]);
  expect(late.map((s) => s.position)).toEqual([0.4, 0.8, 1]);
  expect(late[0].color).toEqual(RED);
});

test("the palette is drawn as a CSS gradient", () => {
  expect(paletteCss(stops())).toBe(
    "linear-gradient(to right, rgb(255 0 0) 10%, rgb(0 255 0) 40%, rgb(0 0 255) 90%)",
  );
});
