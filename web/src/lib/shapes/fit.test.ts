import type { Model } from "#lib/client/index.js";
import type { Round } from "#lib/shapes/round.js";

import { expect, test, vi } from "vitest";

import { distancesBetween } from "#lib/layout.js";
import { fitRound } from "#lib/shapes/fit.js";
import { ROUND_PRESETS } from "#lib/shapes/round.js";
import { generate } from "#lib/shapes/shape.js";

vi.mock("#lib/utils.js", () => ({}));

const [cone, cylinder, dome] = ROUND_PRESETS.map((p) => p.shape);
const counts = [12, 12, 12, 12, 12, 12];

function model(shape: Round, rotation: [number, number, number] = [0, 0, 0]): Model {
  return {
    id: "a",
    name: "a",
    channels_per_node: 3,
    ...generate(shape),
    placement: { position: [1, 2, 3], rotation },
    submodels: [],
  };
}

/** The shape found for a model, and how far the furthest light moved */
function refit(original: Model) {
  const fit = fitRound(original);
  if (!fit) return undefined;
  const rebuilt = { ...original, ...generate(fit.shape), placement: fit.placement };
  return { ...fit, furthest: Math.max(...distancesBetween(original, rebuilt)) };
}

test.each<[string, Round]>([
  ["cone", cone],
  ["clockwise cone", { ...cone, clockwise: true }],
  ["cone from the top", { ...cone, fromTop: true }],
  ["cylinder", cylinder],
  ["full dome", dome],
  ["part of a dome", { ...dome, sweep: 200, start: 280, clockwise: true }],
  ["alternating strands", { ...cone, winding: { type: "strands", counts }, alternate: true }],
  ["rings", { ...cone, winding: { type: "rings", counts } }],
  ["oval strands", { ...dome, sweep: 200, start: 260, depth: 1.3 }],
])("finds a %s again, whichever way it's turned", (_, shape) => {
  for (const rotation of [
    [0, 0, 0],
    [0.2, -0.5, 0.1],
  ] as [number, number, number][]) {
    const found = refit(model(shape, rotation));
    expect(found?.furthest).toBeLessThan(0.04);
    expect(found?.shape.winding.type).toBe(shape.winding.type);
    expect(found?.shape.fromTop).toBe(shape.fromTop);
  }
});

test("finds a tilt that's part of the lights themselves", () => {
  const tilted = model(cylinder, [0.2, 0, 0]);
  const nodes = tilted.nodes.map(([x, y, z]) => [
    x,
    y * Math.cos(0.2) - z * Math.sin(0.2),
    y * Math.sin(0.2) + z * Math.cos(0.2),
  ]);
  const placement = { position: [1, 2, 3] as [number, number, number], rotation: [0, 0, 0] };
  const found = refit({ ...tilted, nodes, placement: placement as Model["placement"] });
  expect(found?.furthest).toBeLessThan(0.02);
  expect(found?.placement.rotation[0]).toBeCloseTo(0.2, 1);
  expect(found?.shape.winding).toMatchObject({ type: "spiral", lights: 100 });
});

test("turns down things that aren't round", () => {
  const line = Array.from({ length: 50 }, (_, i) => [i / 50, 0, 0]);
  const grid = Array.from({ length: 100 }, (_, i) => [
    (i % 10) / 10,
    Math.floor(i / 10) / 10,
    0,
  ]);
  const same = Array.from({ length: 50 }, () => [1, 1, 1]);
  for (const nodes of [line, grid, same, line.slice(0, 2), []]) {
    expect(fitRound({ ...model(cone), nodes, strands: [nodes.length] })).toBeUndefined();
  }
});
