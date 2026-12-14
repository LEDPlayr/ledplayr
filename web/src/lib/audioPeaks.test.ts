import { expect, test } from "vitest";

import { peaksOf } from "#lib/audioPeaks.js";

test("each slice has its quietest and loudest sample", () => {
  const samples = Float32Array.from([0.1, -0.5, 0.2, 0.9, -0.1, 0]);
  expect([...peaksOf(samples, 2)].map((v) => +v.toFixed(2))).toEqual([-0.5, 0.2, -0.1, 0.9]);
});

test("silence is flat, and more slices than samples still works", () => {
  expect([...peaksOf(new Float32Array(4), 2)]).toEqual([0, 0, 0, 0]);
  expect(peaksOf(Float32Array.from([0.5]), 3)).toHaveLength(6);
});
