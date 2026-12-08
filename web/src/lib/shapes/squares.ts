import type { Drawing, Square } from "#lib/shapes/drawing.js";

import { Vector3 } from "three";

/** Comparing every pair of lights gets slow, and bigger models are never drawn */
const MAX_LIGHTS = 1500;
/** How far a light can be from the middle of its square, as a fraction of its size */
const CLOSE = 0.2;
/** For the layers of something flat, in metres */
const DEFAULT_GAP = 0.05;

const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** Where lights are along one direction, with any that are level grouped together */
function levelsAlong(lights: Vector3[], axis: Vector3, tolerance: number) {
  const sorted = lights.map((p, i) => ({ i, at: p.dot(axis) })).sort((a, b) => a.at - b.at);
  const levels: (typeof sorted)[] = [];
  for (const light of sorted) {
    const level = levels.at(-1);
    // Compared with the first, or lights at an angle would all end up in one group
    if (level && light.at - level[0].at < tolerance) level.push(light);
    else levels.push([light]);
  }
  return levels;
}

/** Number the levels so that they're evenly spaced, leaving some out if needed */
function numberLevels(levels: number[]): { numbers: number[]; gap: number } | undefined {
  if (levels.length === 1) return { numbers: [0], gap: DEFAULT_GAP };
  const gaps = levels.slice(1).map((v, i) => v - levels[i]);
  // The closest two might be a few squares apart
  for (const parts of [1, 2, 3]) {
    let gap = Math.min(...gaps) / parts;
    let numbers: number[] = [];
    let start = 0;
    for (let pass = 0; pass < 4; pass++) {
      numbers = [0];
      for (const g of gaps) numbers.push(numbers[numbers.length - 1] + Math.round(g / gap));
      // The best straight line through them
      const [x, y] = [average(numbers), average(levels)];
      gap =
        average(numbers.map((n, i) => (n - x) * (levels[i] - y))) /
        average(numbers.map((n) => (n - x) ** 2));
      start = y - gap * x;
    }
    const furthest = Math.max(...numbers.map((n, i) => Math.abs(start + n * gap - levels[i])));
    if (furthest < gap * CLOSE) return { numbers, gap };
  }
  return undefined;
}

/** The directions that the most pairs of nearby lights line up in, best first */
function commonDirections(lights: Vector3[], nearest: number): Vector3[] {
  const tolerance = nearest * 0.12;
  const cells = new Map<string, { total: Vector3; count: number }>();
  lights.forEach((a, i) => {
    for (const b of lights.slice(i + 1)) {
      const d = b.clone().sub(a);
      if (d.length() > nearest * 8) continue;
      // The same direction either way round
      if ((Math.abs(d.x) > tolerance ? d.x : Math.abs(d.y) > tolerance ? d.y : d.z) < 0) {
        d.negate();
      }
      const key = d
        .toArray()
        .map((v) => Math.round(v / tolerance))
        .join();
      const cell = cells.get(key) ?? { total: new Vector3(), count: 0 };
      cell.total.add(d);
      cell.count++;
      cells.set(key, cell);
    }
  });
  return [...cells.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 40)
    .map((c) => c.total.normalize());
}

/** Three directions at right angles that put the lights into the fewest rows,
 * columns and layers */
function findAxes(lights: Vector3[], nearest: number): Vector3[] {
  const tolerance = nearest * 0.25;
  const count = (axes: Vector3[]) =>
    axes.reduce((total, axis) => total + levelsAlong(lights, axis, tolerance).length, 0);

  let best = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
  let fewest = count(best);
  const directions = commonDirections(lights, nearest);
  directions.forEach((a, i) => {
    for (const other of directions.slice(i + 1)) {
      if (Math.abs(a.dot(other)) > 0.06) continue;
      const b = other.clone().projectOnPlane(a).normalize();
      const axes = [a, b, a.clone().cross(b)];
      const levels = count(axes);
      if (levels < fewest) [best, fewest] = [axes, levels];
    }
  });
  return best;
}

/** Decide which directions are across, up and towards the viewer */
function nameAxes(axes: Vector3[], levels: (axis: Vector3) => number): Vector3[] {
  const most = (options: Vector3[], score: (v: Vector3) => number) =>
    options.reduce((a, b) => (score(b) > score(a) ? b : a));
  // Something flat is drawn on one layer, whichever way it faces
  const flat = axes.find((axis) => levels(axis) === 1);
  const up = most(
    axes.filter((a) => a !== flat),
    (a) => Math.abs(a.y),
  ).clone();
  const rest = axes.filter((a) => a !== flat && Math.abs(a.dot(up)) < 0.5);
  const across = most(rest, (a) => Math.abs(a.x)).clone();
  if (up.y < 0) up.negate();
  if ((Math.abs(across.x) > 1e-6 ? across.x : -across.z) < 0) across.negate();
  return [across, up, across.clone().cross(up)];
}

/** Find squared paper that a model's lights would fit on, however it's turned */
export function findSquares(nodes: number[][]): Drawing | undefined {
  if (nodes.length < 4 || nodes.length > MAX_LIGHTS) return undefined;
  const lights = nodes.map(([x, y, z]) => new Vector3(x, y, z));
  const nearest = Math.min(
    ...lights.flatMap((a, i) => lights.slice(i + 1).map((b) => a.distanceTo(b))),
  );
  if (!(nearest > 0)) return undefined;

  const tolerance = nearest * 0.25;
  const axes = nameAxes(
    findAxes(lights, nearest),
    (axis) => levelsAlong(lights, axis, tolerance).length,
  );
  // Layers are numbered from the front
  axes[2].negate();

  const at = lights.map((): Square => [0, 0, 0]);
  const gaps: Drawing["gaps"] = [0, 0, 0];
  for (const [i, axis] of axes.entries()) {
    const levels = levelsAlong(lights, axis, tolerance);
    // Lights that are lined up share rows and columns
    if (levels.length > lights.length / 2) return undefined;
    const numbered = numberLevels(levels.map((level) => average(level.map((l) => l.at))));
    if (!numbered) return undefined;
    const { numbers, gap } = numbered;
    gaps[i] = Number(gap.toFixed(5));
    // Models stand on the ground, and turn around the middle
    const middle = i === 1 ? 0 : Math.round(numbers[numbers.length - 1] / 2);
    levels.forEach((level, n) => {
      for (const light of level) at[light.i][i] = numbers[n] - middle;
    });
  }
  if (new Set(at.map((square) => square.join())).size < at.length) return undefined;
  return { type: "drawing", gaps, lights: at.map((square, id) => ({ id, at: square })) };
}
