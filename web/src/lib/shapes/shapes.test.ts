import type { Round } from "#lib/shapes/round.js";

import { Vector3 } from "three";
import { describe, expect, test } from "vitest";

import {
  addOutlinePoint,
  changeSweep,
  changeWinding,
  roundWires,
  setRoundCounts,
} from "#lib/shapes/round.js";
import { generate, measure, PRESETS, scaleShape } from "#lib/shapes/shape.js";
import { countForSpacing, placeLights, shareOut, spacing } from "#lib/shapes/wire.js";

const cone = PRESETS[0].shape;
const sphere = PRESETS[3].shape;
const total = (counts: number[]) => counts.reduce((a, b) => a + b, 0);
const radius = ([x, , z]: number[]) => Math.hypot(x, z);

function wound(
  type: "rings" | "strands",
  counts: number[],
  settings: Partial<Round> = {},
): Round {
  return { ...cone, ...settings, winding: { type, counts } };
}

function expectClose(actual: number[][], expected: number[][], digits = 4) {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((n, i) =>
    n.forEach((v, axis) => expect(actual[i][axis]).toBeCloseTo(v, digits)),
  );
}

describe("wires", () => {
  const corners = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
    [0, 0],
  ];
  const square = corners.map(([x, y]) => new Vector3(x, y, 0));

  test("an open one has a light at each end", () => {
    const lights = placeLights({ points: square.slice(0, 2), closed: false }, 3);
    expect(lights.map((l) => l.x)).toEqual([0, 0.5, 1]);
  });

  test("on a closed one, the last light doesn't overlap the first", () => {
    expect(placeLights({ points: square, closed: true }, 4)).toEqual(square.slice(0, 4));
  });

  test("one light goes at the start, even on a wire with no length", () => {
    expect(placeLights({ points: square, closed: false }, 1)).toEqual([square[0]]);
    const none = { points: [square[0], square[0]], closed: true };
    expect(placeLights(none, 2)).toEqual([square[0], square[0]]);
  });

  test("counts and spacings convert both ways", () => {
    for (const closed of [true, false]) {
      expect(countForSpacing(2, closed, spacing(2, closed, 9)!)).toBe(9);
    }
    expect(spacing(2, false, 1)).toBeUndefined();
  });

  test("sharing out adds up, and gives everything at least one", () => {
    for (const lights of [5, 6, 7, 50, 100, 101]) {
      const counts = shareOut(lights, [0, 1, 2, 30, 4]);
      expect(total(counts)).toBe(lights);
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(1);
    }
    expect(shareOut(2, [1, 1, 1])).toEqual([1, 1, 1]);
    expect(shareOut(6, [0, 0, 0])).toEqual([2, 2, 2]);
    expect(shareOut(100, [1, 1, 2])).toEqual([25, 25, 50]);
  });
});

describe("round", () => {
  test("every preset makes the lights it says it does", () => {
    for (const { shape } of PRESETS) {
      const { nodes, strands } = generate(shape);
      expect(nodes).toHaveLength(total(strands));
      expect(nodes.flat().every(Number.isFinite)).toBe(true);
      expect(Math.min(...nodes.map((n) => n[1]))).toBeGreaterThanOrEqual(0);
    }
  });

  test("lights on a cone spiral are the same distance apart along the wire", () => {
    const [bottom, top] = cone.outline;
    const turns = 8;
    // Length per unit of height fraction, worked out separately from the generator
    const speed = (t: number) =>
      Math.hypot(
        top.height - bottom.height,
        top.radius - bottom.radius,
        2 * Math.PI * turns * (bottom.radius + (top.radius - bottom.radius) * t),
      );
    const between = (from: number, to: number) => {
      const steps = Array.from(
        { length: 100 },
        (_, i) => from + ((to - from) * (i + 0.5)) / 100,
      );
      return (total(steps.map(speed)) / 100) * (to - from);
    };

    const heights = generate(cone).nodes.map((n) => n[1] / top.height);
    const gaps = heights.slice(1).map((h, i) => between(heights[i], h));
    const average = total(gaps) / gaps.length;
    expect(average).toBeCloseTo(measure(cone)[0].length / 99, 4);
    for (const gap of gaps) expect(Math.abs(gap / average - 1)).toBeLessThan(0.005);
  });

  test("a spiral starts and ends at the ends of the outline", () => {
    const up = generate(cone).nodes;
    expectClose([up[0]], [[0, 0, -0.4]]);
    expect(up.at(-1)![1]).toBeCloseTo(1.5);
    expect(radius(up.at(-1)!)).toBeCloseTo(0.03);

    const down = generate({ ...cone, fromTop: true }).nodes;
    expect(down[0][1]).toBeCloseTo(1.5);
    expect(down.at(-1)![1]).toBeCloseTo(0);
  });

  test("clockwise is the mirror image", () => {
    const mirrored = generate(cone).nodes.map(([x, y, z]) => [-x, y, z]);
    expectClose(generate({ ...cone, clockwise: true }).nodes, mirrored);
  });

  test("changing the winding keeps the outline and about the same lights", () => {
    let shape: Round = { ...cone, outline: [cone.outline[0], { height: 1.5, radius: 0.1 }] };
    const { outline } = shape;
    for (const type of ["rings", "strands", "spiral"] as const) {
      shape = changeWinding(shape, type);
      expect(shape.outline).toBe(outline);
      expect(shape.winding.type).toBe(type);
      expect(Math.abs(generate(shape).nodes.length - 100)).toBeLessThan(5);
    }
  });

  test("sharing lights between rings gives smaller rings fewer", () => {
    const even = wound("rings", [1, 1, 1, 1, 1]);
    const lengths = measure(even).map((m) => m.length);
    const shape = setRoundCounts(even, shareOut(100, lengths));
    const counts = generate(shape).strands;
    expect(total(counts)).toBe(100);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(counts[0]).toBeGreaterThan(counts[4]);

    // It isn't a rule that's applied again when the outline changes
    const wider = { ...shape, outline: [shape.outline[0], { height: 1.5, radius: 2 }] };
    expect(generate(wider).strands).toEqual(counts);
  });

  test("rings aren't put where the outline closes to a point", () => {
    for (const n of generate(sphere).nodes) expect(radius(n)).toBeGreaterThan(0.05);
  });

  test("alternate rings start in the same place but run the other way", () => {
    const { nodes } = generate(wound("rings", [4, 4], { start: 0, alternate: true }));
    expect(nodes[0][0]).toBeCloseTo(0);
    expect(nodes[4][0]).toBeCloseTo(0);
    expect(nodes[1][0]).toBeGreaterThan(0);
    expect(nodes[5][0]).toBeLessThan(0);
  });

  test("alternate partial rings start where the last one ended", () => {
    const { nodes } = generate(
      wound("rings", [5, 5], { start: 270, sweep: 180, alternate: true }),
    );
    expect([0, 4, 5, 9].map((i) => Math.sign(nodes[i][0]))).toEqual([-1, 1, 1, -1]);
  });

  test("alternate strands run the other way", () => {
    const { nodes } = generate(wound("strands", [3, 3, 3], { alternate: true }));
    const heights = [0, 0.75, 1.5, 1.5, 0.75, 0, 0, 0.75, 1.5];
    expectClose(
      nodes.map((n) => [n[1]]),
      heights.map((h) => [h]),
    );
  });

  test("strands around part of a circle reach both edges", () => {
    const { nodes } = generate(wound("strands", [2, 2, 2], { start: 270, sweep: 180 }));
    expectClose(
      [nodes[0], nodes[2], nodes[4]],
      [
        [-0.4, 0, 0],
        [0, 0, 0.4],
        [0.4, 0, 0],
      ],
    );
  });

  test("changing the sweep keeps it facing the same way", () => {
    const half = changeSweep(cone, 180);
    expect(half).toMatchObject({ start: 270, sweep: 180 });
    expect(changeSweep(half, 360).start).toBe(180);
  });

  test("depth only affects front to back", () => {
    const { nodes } = generate(wound("strands", [2, 2, 2, 2], { start: 0, depth: 0.5 }));
    expectClose(
      [nodes[0], nodes[2]],
      [
        [0, 0, 0.2],
        [0.4, 0, 0],
      ],
    );
  });

  test("a smooth outline passes through its points, and is never inside out", () => {
    const outline = [
      { height: 0, radius: 0.1 },
      { height: 0.1, radius: 1 },
      { height: 1, radius: 0 },
    ];
    const [wire] = roundWires(
      wound("strands", [2], { outline, smooth: true, start: 0, sweep: 90 }),
    );
    expect(Math.min(...wire.points.map((p) => Math.min(p.x, p.z)))).toBeGreaterThanOrEqual(0);
    for (const { height, radius: r } of outline) {
      const gaps = wire.points.map((p) => Math.hypot(p.y - height, Math.hypot(p.x, p.z) - r));
      expect(Math.min(...gaps)).toBeLessThan(0.01);
    }
  });

  test("outlines with points in the same place still work", () => {
    const p = { height: 1, radius: 0.5 };
    for (const outline of [
      [p, p],
      [p, p, p],
      [cone.outline[0], p, p],
    ]) {
      for (const shape of [cone, wound("rings", [3, 3]), wound("strands", [3, 3])]) {
        for (const smooth of [true, false]) {
          const { nodes } = generate({ ...shape, outline, smooth });
          expect(nodes.flat().every(Number.isFinite)).toBe(true);
        }
      }
    }
  });

  test("adding an outline point doesn't change a straight shape", () => {
    const outline = addOutlinePoint(cone);
    expect(outline).toHaveLength(3);
    expectClose(generate({ ...cone, outline }).nodes, generate(cone).nodes);
  });

  test("scaling a shape scales its lights", () => {
    const doubled = generate(cone).nodes.map((n) => n.map((v) => v * 2));
    expectClose(generate(scaleShape(cone, 2)).nodes, doubled);
  });
});
