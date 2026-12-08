import type { Model } from "#lib/client/index.js";
import type { Shape } from "#lib/shapes/shape.js";

import { expect, test, vi } from "vitest";

import { distancesBetween } from "#lib/layout.js";
import { recognise } from "#lib/shapes/recognise.js";
import { generate, PRESETS } from "#lib/shapes/shape.js";

vi.mock("#lib/utils.js", () => ({}));

function model(shape: Shape): Model {
  return {
    id: "a",
    name: "a",
    channels_per_node: 3,
    ...generate(shape),
    placement: { position: [1, 2, 3], rotation: [0.1, 0.5, 0] },
    submodels: [],
  };
}

function preset<T extends Shape["type"]>(name: string, type: T) {
  const shape = PRESETS.find((p) => p.name === name)?.shape;
  if (shape?.type !== type) throw new Error(`No ${type} called ${name}`);
  return shape as Extract<Shape, { type: T }>;
}
const matrix = preset("Matrix", "grid");
const icicles = preset("Icicles", "drops");

test.each<[string, Shape]>([
  ...PRESETS.map((p): [string, Shape] => [p.name, p.shape]),
  ["backwards arch", { ...preset("Arch", "arc"), reverse: true }],
  ["shallow arch", { ...preset("Arch", "arc"), angle: 100, height: 0.3 }],
  ["anticlockwise circle", { ...preset("Circle", "arc"), reverse: true }],
  ["matrix in columns", { ...matrix, columns: 8, vertical: true, fromRight: true }],
  ["matrix that doesn't alternate", { ...matrix, alternate: false, fromTop: false }],
  ["matrix of panels", { ...matrix, rows: 8, columns: 8, panelsAcross: 2, panelsDown: 2 }],
  [
    "stack of panels with every other one upside down",
    {
      ...matrix,
      columns: 32,
      rows: 8,
      panelsDown: 4,
      width: 0.31,
      height: 0.31,
      vertical: true,
      fromTop: false,
      fromRight: true,
      alternatePanels: true,
    },
  ],
  [
    "stack of panels with an odd one out",
    {
      ...matrix,
      columns: 32,
      rows: 8,
      panelsDown: 4,
      width: 0.31,
      height: 0.31,
      vertical: true,
      fromTop: false,
      fromRight: true,
      panelCorners: ["bottom right", "top left", "bottom right", "bottom left"],
    },
  ],
  ["drops from the bottom", { ...icicles, fromBottom: true }],
  ["drops that alternate", { ...icicles, alternate: true }],
])("recognises a %s", (_, shape) => {
  const original = model(shape);
  const found = recognise(original);
  expect(found?.shape.type).toBe(shape.type);
  const rebuilt = { ...original, ...generate(found!.shape), placement: found!.placement };
  expect(rebuilt.strands).toEqual(original.strands);
  expect(Math.max(...distancesBetween(original, rebuilt))).toBeLessThan(0.04);

  if (shape.type === "grid" || shape.type === "drops") {
    const { type, ...settings } = shape;
    const numbers = ["width", "height", "gap", "points"];
    for (const [key, value] of Object.entries(settings)) {
      if (!numbers.includes(key))
        expect(found?.shape, `${type} ${key}`).toHaveProperty(key, value);
    }
  }
});

test("turns down things that aren't a shape", () => {
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const scattered = Array.from({ length: 60 }, () => [random(), random(), random()]);
  const same = Array.from({ length: 50 }, () => [1, 1, 1]);
  for (const nodes of [scattered, same, scattered.slice(0, 2), []]) {
    const strands = [nodes.length];
    expect(recognise({ ...model(matrix), nodes, strands })).toBeUndefined();
  }
});
