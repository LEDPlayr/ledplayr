import { expect, test } from "vitest";

import { EDGE_PX, edgeStep, forFrame, MAX_STEP_PX } from "#lib/autoScroll.js";

test("it only scrolls near an edge, towards it, faster the nearer", () => {
  expect(edgeStep(500, 0, 1000)).toBe(0);
  expect(edgeStep(EDGE_PX + 1, 0, 1000)).toBe(0);
  expect(edgeStep(EDGE_PX - 1, 0, 1000)).toBeLessThan(0);
  expect(edgeStep(1000 - EDGE_PX + 1, 0, 1000)).toBeGreaterThan(0);

  const near = edgeStep(1000 - EDGE_PX / 4, 0, 1000);
  const nearer = edgeStep(1000 - 1, 0, 1000);
  expect(nearer).toBeGreaterThan(near);
});

test("past the edge it scrolls as fast as it goes", () => {
  expect(edgeStep(-50, 0, 1000)).toBe(-MAX_STEP_PX);
  expect(edgeStep(1200, 0, 1000)).toBe(MAX_STEP_PX);
});

test("a small view keeps most of itself for dropping", () => {
  // A quarter of 80 pixels at each end
  expect(edgeStep(25, 0, 80)).toBe(0);
  expect(edgeStep(15, 0, 80)).toBeLessThan(0);
  expect(edgeStep(5, 5, 5)).toBe(0);
});

test("it scrolls as fast however often the screen draws", () => {
  expect(forFrame(12, 1000 / 60)).toBe(12);
  expect(forFrame(12, 1000 / 120)).toBe(6);
  expect(forFrame(12, 100)).toBe(72);
  // A tab that was hidden doesn't jump a long way
  expect(forFrame(12, 5000)).toBe(72);
});
