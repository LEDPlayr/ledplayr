import type { Model } from "#lib/client/index.js";
import type { Drawing } from "#lib/shapes/drawing.js";
import type { Shape } from "#lib/shapes/shape.js";

import { Euler, Vector3 } from "three";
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
  // One light could be anything
  ...PRESETS.filter((p) => p.shape.type !== "drawing").map((p): [string, Shape] => [
    p.name,
    p.shape,
  ]),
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

/** An animal with two sides, and a nose in between */
const animal: Drawing = {
  type: "drawing",
  gaps: [0.03, 0.025, 0.05],
  lights: [
    ...["#...#", "#...#", "####.", "..#..", "..##."],
    ...["#...#", "#...#", "####.", "..#..", "..##."],
  ]
    .flatMap((line, i) =>
      [...line].flatMap((c, x) => (c === "#" ? [[x - 2, i % 5, i < 5 ? -1 : 1]] : [])),
    )
    .concat([[2, 3, 0]])
    .map(([x, y, z], id) => ({ id, at: [x, y, z] })),
};

test.each<[string, number[]]>([
  ["straight on", [0, 0, 0]],
  ["turned", [0.1, -0.5, 0.05]],
])("recognises a drawing that's %s", (_, [x, y, z]) => {
  const drawn = generate(animal).nodes.map((n) =>
    new Vector3(...n).applyEuler(new Euler(x, y, z)).toArray(),
  );
  const original = { ...model(animal), nodes: drawn };
  const found = recognise(original)!;
  expect(found.shape).toEqual(animal);
  const rebuilt = { ...original, ...generate(found.shape), placement: found.placement };
  expect(Math.max(...distancesBetween(original, rebuilt))).toBeLessThan(0.001);
});

test("draws something flat on one layer, whichever way it faces", () => {
  const lights = animal.lights.filter((l) => l.at[2] === -1);
  const nodes = generate({ ...animal, lights }).nodes.map(([x, y]) => [0, y, x]);
  const found = recognise({ ...model(animal), nodes, strands: [nodes.length] });
  expect(found?.shape).toMatchObject({ type: "drawing" });
  const layers = (found!.shape as Drawing).lights.map((l) => l.at[2]);
  expect(new Set(layers).size).toBe(1);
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
