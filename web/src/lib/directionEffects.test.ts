import type { Layout } from "#lib/client/index.js";
import type { DisplayNode } from "#lib/layout.js";

import { expect, test, vi } from "vitest";

import {
  acrossBox,
  drips,
  explosion3d,
  fireworks3d,
  levelMeter1d,
  meteors1d,
  onStrands,
  stripes1d,
  stripes3d,
} from "#lib/directionEffects.js";
import { bars, barsAt } from "#lib/effects2d.js";
import { indexLayout } from "#lib/layout.js";

vi.mock("#lib/client/index.js", () => ({}));
vi.mock("#lib/stores.js", () => ({}));

const RED = { r: 255, g: 0, b: 0 };
const GREEN = { r: 0, g: 255, b: 0 };
const BLUE = { r: 0, g: 0, b: 255 };
const WHITE = { r: 255, g: 255, b: 255 };
const colors = [RED, GREEN, BLUE, WHITE].map((color) => ({ color }));
const letters = (cs: { r: number; g: number; b: number }[]) =>
  cs.map((c) => (c === WHITE ? "W" : c === RED ? "R" : c === GREEN ? "G" : "B")).join("");

// Like the local icicles: strands of five, wired from the top down, except the last
const icicle = (strand: number, upward = false): DisplayNode[] =>
  Array.from({ length: 5 }, (_, i) => ({
    x: strand,
    y: upward ? i * 0.1 : 0.4 - i * 0.1,
    z: 0,
    node: strand * 5 + i,
    strand,
  }));
const icicles = [...icicle(0), ...icicle(1), ...icicle(2, true)];

test("every light knows its strand", () => {
  const layout = {
    version: 1,
    revision: 1,
    controllers: [],
    groups: [],
    models: [
      {
        nodes: [
          [0, 0, 0],
          [0, 0, 0],
          [0, 0, 0],
        ],
        strands: [2, 1],
      },
      {
        nodes: [
          [0, 0, 0],
          [0, 0, 0],
        ],
        strands: [5],
      },
    ].map((m, i) => ({
      ...m,
      id: `${i}`,
      name: `${i}`,
      channels_per_node: 3,
      placement: { position: [0, 0, 0], rotation: [0, 0, 0] },
      submodels: [],
    })),
  } as Layout;
  // The second model's strands don't add up, so it's one
  expect(indexLayout(layout).nodes.map((n) => n.strand)).toEqual([0, 0, 1, 2, 2]);
});

test("strands are measured from the top, whichever way they're wired", () => {
  const on = onStrands(icicles);
  expect(on.map((s) => s.index)).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2]);
  expect(on.slice(0, 5).map((s) => s.down)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  expect(on.slice(10).map((s) => s.down)).toEqual([1, 0.75, 0.5, 0.25, 0]);
});

test("drips run down each strand", () => {
  const p = { color: WHITE, background: null, density: 1, tail: 0.3 };
  const on = onStrands(icicles);
  // Where the brightest light on each strand is, over a second
  const lowest = (t: number) =>
    [0, 1, 2].map((strand) => {
      const lit = on
        .filter((s) => s.index === strand)
        .map((s) => ({ down: s.down, a: drips(9, s, t, p).a ?? 1 }));
      return lit.reduce((best, l) => (l.a > best.a ? l : best)).down;
    });
  const times = Array.from({ length: 40 }, (_, i) => i * 0.025);
  for (let strand = 0; strand < 3; strand++) {
    const path = times.map((t) => lowest(t)[strand]);
    // Each one goes from the top to the bottom, then starts again
    expect(path.some((d) => d === 0)).toBe(true);
    expect(path.some((d) => d === 1)).toBe(true);
    const restarts = path.filter((d, i) => i > 0 && d < path[i - 1]).length;
    expect(restarts).toBeLessThanOrEqual(2);
  }
  // Nothing drips with no chance of it
  expect(on.every((s) => drips(9, s, 0.5, { ...p, density: 0 }).a === 0)).toBe(true);
});

test("stripes along the wire, mirrored from the middle and moving out", () => {
  const p = { colors, width: 2, movement: 1 as const, mirror: false };
  expect(letters(stripes1d(8, 0, p))).toBe("RRGGBBWW");
  expect(letters(stripes1d(8, 0.5, p))).toBe("WRRGGBBW");
  expect(letters(stripes1d(8, 0.5, { ...p, movement: -1 }))).toBe("RGGBBWWR");
  expect(letters(stripes1d(8, 3, { ...p, movement: 0 }))).toBe("RRGGBBWW");
  const mirrored = letters(stripes1d(9, 0, { ...p, mirror: true }));
  // The middle stripe is a little wider, as in xLights
  expect(mirrored).toBe("BGGRRRGGB");
  expect(mirrored).toBe([...mirrored].reverse().join(""));
});

test("stripes round an axis make a barber's pole on a helix", () => {
  // Like the local drain pipe: ten lights a turn, two centimetres apart
  const helix: DisplayNode[] = Array.from({ length: 200 }, (_, i) => {
    const angle = (i / 10) * 2 * Math.PI;
    return {
      x: 5 + 0.075 * Math.cos(angle),
      y: i * 0.0195,
      z: 0.075 * Math.sin(angle),
      node: i,
      strand: 0,
    };
  });
  const p = { colors, axis: "y" as const, repeats: 1, twist: 1, movement: 1 as const };
  const at = (t: number) => letters(stripes3d(helix, t, p));
  const now = at(0);
  // Every colour, in bands, twisting round as they go up
  expect(new Set(now).size).toBe(4);
  // Lights straight above each other differ, since the stripes twist, until they've
  // gone round once: a metre, at one turn a metre
  expect(now[0]).not.toBe(now[30]);
  expect(now[0]).toBe(now[50]);
  // Turning: after a quarter of a second, a quarter of a stripe further round
  expect(at(1)).not.toBe(now);
  expect(at(4)).toBe(now);
  // The middle of the lights is found, wherever they are
  expect(
    letters(
      stripes3d(
        helix.map((n) => ({ ...n, x: n.x - 5 })),
        0,
        p,
      ),
    ),
  ).toBe(now);
});

test("bars run along any axis with the same maths", () => {
  const p = {
    color: RED,
    background: BLUE,
    axis: "u" as const,
    count: 2,
    softness: 0.05,
    speed: 1,
    direction: 1 as const,
  };
  for (const u of [0, 0.1, 0.33, 0.8]) expect(barsAt(u, 0.3, p)).toEqual(bars(u, 0.9, 0.3, p));
  const pipe = Array.from({ length: 5 }, (_, i) => ({ x: 0, y: i, z: 0, node: i, strand: 0 }));
  expect(acrossBox(pipe, "y")).toEqual([0, 0.25, 0.5, 0.75, 1]);
  expect(acrossBox(pipe, "x")).toEqual([0.5, 0.5, 0.5, 0.5, 0.5]);
});

test("meteors run along the wire, and back", () => {
  const p = {
    color: RED,
    background: BLUE,
    spawnInterval: 10,
    speed: 1,
    trailDuration: 0.3,
    width: 0.1,
    seed: 1,
    reverse: false,
  };
  const head = (t: number, reverse = false) => {
    const b = meteors1d(21, t, { ...p, reverse });
    return b.indexOf(Math.max(...b));
  };
  expect(head(0.3)).toBeLessThan(head(0.6));
  expect(head(0.3, true)).toBeGreaterThan(head(0.6, true));
  expect(meteors1d(21, 9, p).every((b) => b === 0)).toBe(true);
});

test("a level meter fills along the wire, or up each strand", () => {
  const palette = [{ color: GREEN }, { color: RED }];
  const p = { palette, background: null, band: "bass" as const, eachStrand: false };
  const energy = { bass: 0.5, mid: 0, treble: 0 };
  const lit = (ls: { a?: number }[]) => ls.map((l) => (l.a === 0 ? "." : "#")).join("");
  expect(lit(levelMeter1d(icicles, energy, p))).toBe("########.......");
  expect(lit(levelMeter1d(icicles, energy, { ...p, eachStrand: true }))).toBe(
    "..###..######..",
  );
  expect(lit(levelMeter1d(icicles, { ...energy, bass: 0 }, p))).toBe("...............");
});

// A 1 m cube of lights, 11 on a side
const cube: DisplayNode[] = [];
for (let x = 0; x <= 10; x++)
  for (let y = 0; y <= 10; y++)
    for (let z = 0; z <= 10; z++)
      cube.push({ x: x / 10, y: y / 10, z: z / 10, node: cube.length, strand: 0 });

test("an explosion's shell grows out from the middle of the lights", () => {
  const p = { color: RED, background: null, width: 0.05 };
  const lit = (t: number) =>
    cube
      .filter((_, i) => (explosion3d(cube, t, p)[i].a ?? 1) > 0.5)
      .map((n) => Math.hypot(n.x - 0.5, n.y - 0.5, n.z - 0.5));
  for (const t of [0.2, 0.4]) {
    const radii = lit(t);
    expect(radii.length).toBeGreaterThan(0);
    for (const r of radii) expect(Math.abs(r - t)).toBeLessThan(0.05);
  }
  // It fades as it goes
  const brightest = (t: number) => Math.max(...explosion3d(cube, t, p).map((l) => l.a ?? 1));
  expect(brightest(2)).toBeLessThan(brightest(0.4));
});

test("fireworks burst high in the lights, in one colour each, and fall", () => {
  const palette = [{ color: RED }, { color: BLUE }];
  const p = {
    palette,
    background: null,
    spawnInterval: 2,
    particleCount: 30,
    speed: 0.4,
    gravity: 0.3,
    trailDuration: 0.4,
    width: 0.06,
  };
  const litAt = (t: number, gravity = p.gravity) => {
    const lights = fireworks3d(cube, 5, t, { ...p, gravity });
    return cube.map((n, i) => ({ n, c: lights[i] })).filter(({ c }) => (c.a ?? 1) > 0.2);
  };
  const early = litAt(0.3);
  const late = litAt(0.7);
  expect(early.length).toBeGreaterThan(5);
  expect(late.length).toBeGreaterThan(5);
  // One burst at a time is one colour
  expect(new Set(early.map(({ c }) => `${c.r},${c.g},${c.b}`)).size).toBe(1);
  // Bursts are in the top half, and the sparks fall
  const height = (lit: typeof early) => lit.reduce((a, { n }) => a + n.y, 0) / lit.length;
  expect(height(early)).toBeGreaterThan(0.5);
  expect(height(late)).toBeLessThan(height(litAt(0.7, 0)));
  // Spread out every way
  const spread = (lit: typeof early, axis: "x" | "z") =>
    Math.max(...lit.map(({ n }) => n[axis])) - Math.min(...lit.map(({ n }) => n[axis]));
  expect(spread(late, "x")).toBeGreaterThan(0.3);
  expect(spread(late, "z")).toBeGreaterThan(0.3);
  // Gone before the next, and the same every time
  expect(litAt(1.6)).toEqual([]);
  expect(fireworks3d(cube, 5, 0.7, p)).toEqual(fireworks3d(cube, 5, 0.7, p));
});
