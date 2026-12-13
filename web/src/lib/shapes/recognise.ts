import type { Model, Placement } from "#lib/client/index.js";
import type { Arc } from "#lib/shapes/arc.js";
import type { Grid } from "#lib/shapes/grid.js";
import type { Drops, Path, Point } from "#lib/shapes/path.js";
import type { Shape } from "#lib/shapes/shape.js";

import { Euler, Line3, Matrix4, Quaternion, Vector3 } from "three";

import { align, minimise } from "#lib/shapes/align.js";
import { fitRound } from "#lib/shapes/fit.js";
import { CORNERS, patternCorners } from "#lib/shapes/grid.js";
import { generate } from "#lib/shapes/shape.js";
import { findSquares } from "#lib/shapes/squares.js";

interface Recognised {
  shape: Shape;
  placement: Placement;
}

/** How far out a light can be on average, as a fraction of the model's size... */
const CLOSE_FOR_SIZE = 0.02;
/** ...and of the gap between lights, which matters more for long thin models */
const CLOSE_FOR_GAP = 0.5;
const MAX_POINTS = 12;

const vector = ([x, y, z]: number[]) => new Vector3(x, y, z);
const round = (value: number, digits = 4) => Number(value.toFixed(digits));
const roundPoint = (p: Vector3): Point => [round(p.x), round(p.y), round(p.z)];
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

function sizeOf(nodes: number[][]): number {
  const spans = [0, 1, 2].map((axis) => {
    const values = nodes.map((n) => n[axis]);
    return Math.max(...values) - Math.min(...values);
  });
  return Math.hypot(...spans);
}

/** How far apart two sets of lights are on average, once lined up */
function errorBetween(from: number[][], to: number[][]): number {
  const matrix = align(from, to);
  return average(from.map((p, i) => vector(p).applyMatrix4(matrix).distanceTo(vector(to[i]))));
}

function gapsBetween(nodes: number[][]): number[] {
  return nodes.slice(1).map((n, i) => vector(n).distanceTo(vector(nodes[i])));
}

/** Where to put a shape so that it's in the same place as a model */
function placementFor(shape: Shape, model: Model): Placement {
  const { position, rotation } = model.placement;
  const matrix = new Matrix4()
    .compose(
      new Vector3(...position),
      new Quaternion().setFromEuler(new Euler(...rotation, "XYZ")),
      new Vector3(1, 1, 1),
    )
    .multiply(align(generate(shape).nodes, model.nodes));
  const { x, y, z } = new Euler().setFromRotationMatrix(matrix, "XYZ");
  return {
    position: new Vector3().setFromMatrixPosition(matrix).toArray(),
    rotation: [x, y, z],
  };
}

/** Leave out points that are nearly on a straight line between others. This is the
 * Douglas-Peucker method. */
function simplify(points: Vector3[], tolerance: number): Vector3[] {
  if (points.length < 3) return points;
  const line = new Line3(points[0], points[points.length - 1]);
  const distances = points.map((p) =>
    line.closestPointToPoint(p, true, new Vector3()).distanceTo(p),
  );
  const furthest = distances.indexOf(Math.max(...distances));
  if (distances[furthest] <= tolerance) return [points[0], points[points.length - 1]];
  return [
    ...simplify(points.slice(0, furthest + 1), tolerance),
    ...simplify(points.slice(furthest), tolerance).slice(1),
  ];
}

function recognisePath(model: Model, size: number, close: number): Path | undefined {
  const { nodes } = model;
  if (model.strands.length !== 1) return undefined;
  const lights = nodes.map(vector);
  const gap = median(gapsBetween(nodes));
  // A jump means it isn't one continuous line
  if (Math.max(...gapsBetween(nodes)) > gap * 3) return undefined;

  const closed =
    lights.length > 3 && lights[0].distanceTo(lights[lights.length - 1]) < gap * 1.5;
  const findCorners = (line: Vector3[], tolerance: number) =>
    closed ? simplify([...line, line[0]], tolerance).slice(0, -1) : simplify(line, tolerance);

  const build = (points: Vector3[]): Path => ({
    type: "path",
    points: points.map((p) => p.toArray()),
    closed,
    smooth: false,
    lights: nodes.length,
    reverse: false,
  });
  // Corners don't have to be where a light is, so move them to the best place
  const refine = (corners: Vector3[]) => {
    const split = (values: number[]) =>
      corners.map((_, i) => vector(values.slice(i * 3, i * 3 + 3)));
    const { inputs } = minimise(
      (values) =>
        generate(build(split(values))).nodes.flatMap((p, i) =>
          p.map((v, axis) => v - nodes[i][axis]),
        ),
      corners.flatMap((c) => c.toArray()),
      20,
    );
    return split(inputs);
  };

  let corners = findCorners(lights, Math.max(size * 0.01, gap * 0.4));
  if (corners.length < 2 || corners.length > Math.min(MAX_POINTS, nodes.length / 4)) {
    return undefined;
  }
  // A corner between two lights is found as two, which then end up close together
  // or in a straight line
  corners = refine(findCorners(refine(corners), gap * 0.6));

  const path = { ...build(corners), points: corners.map(roundPoint) };
  const error = average(
    generate(path).nodes.map((p, i) => vector(p).distanceTo(vector(nodes[i]))),
  );
  return error < close ? path : undefined;
}

function recogniseDrops(
  { nodes, strands }: Model,
  size: number,
  close: number,
): Drops | undefined {
  if (strands.length < 2) return undefined;
  let next = 0;
  const drops = strands.map((count) => {
    const lights = nodes.slice(next, next + count).map(vector);
    next += count;
    return { first: lights[0], last: lights[lights.length - 1], count };
  });

  // Drops hang straight down, whichever way they run
  const long = drops.filter((d) => d.count > 1);
  if (long.length === 0) return undefined;
  const runsUp = long.map((d) => d.last.y > d.first.y);
  const fromBottom = runsUp[0];
  const alternate = long.length > 1 && long.length === drops.length && runsUp[1] !== runsUp[0];
  const tops = drops.map((d) => (d.last.y > d.first.y ? d.last : d.first));
  const gap = average(long.map((d) => d.first.distanceTo(d.last) / (d.count - 1)));

  // Anything else that's all the same length is more likely to be a matrix
  const same = strands.every((s) => s === strands[0]);
  if (same && (fromBottom || alternate)) return undefined;

  const line = simplify(tops, size * 0.01);
  // A curve of drops has too many corners to be a path
  if (line.length > Math.max(2, Math.min(MAX_POINTS, drops.length / 3))) return undefined;
  const shape: Drops = {
    type: "drops",
    points: line.map(roundPoint),
    counts: [...strands],
    gap: round(gap),
    reverse: false,
    fromBottom,
    alternate,
  };
  return errorBetween(generate(shape).nodes, nodes) < close ? shape : undefined;
}

const divisors = (n: number) =>
  Array.from({ length: n }, (_, i) => i + 1).filter((i) => n % i === 0);

function recogniseGrid({ nodes }: Model, close: number): Grid | undefined {
  const lights = nodes.map(vector);
  const along = lights[1].clone().sub(lights[0]);
  const step = along.length();
  if (!(step > 0)) return undefined;

  // The first row or column ends where it stops going the same way
  const turn = lights
    .slice(1)
    .findIndex((p, i) => p.clone().sub(lights[i]).distanceTo(along) > step * 0.5);
  const length = turn + 1;
  const strands = lights.length / length;
  if (turn < 1 || strands < 2 || !Number.isInteger(strands)) return undefined;

  const firstEnd = lights[length - 1];
  const direction = firstEnd.clone().sub(lights[0]).normalize();
  const secondStart = lights[length];
  const secondRuns = lights[length + 1].clone().sub(secondStart).dot(direction);
  const sideways = secondStart.clone().sub(lights[0]).projectOnPlane(direction);

  const vertical = Math.abs(direction.y) > Math.abs(direction.x);
  const [up, right] = vertical ? [direction.y, sideways.x] : [sideways.y, direction.x];
  const extent = (axis: Vector3) => {
    const values = lights.map((p) => p.dot(axis));
    return round(Math.max(...values) - Math.min(...values));
  };
  const extents = [extent(direction), extent(sideways.normalize())];
  const [height, width] = vertical ? extents : extents.reverse();

  const layouts = divisors(strands)
    .reverse()
    .flatMap((perPanel) =>
      divisors(strands / perPanel).flatMap((panelsAcross) =>
        [false, true].map((alternatePanels): Grid => {
          const [columns, rows] = vertical ? [perPanel, length] : [length, perPanel];
          return {
            type: "grid",
            columns,
            rows,
            panelsAcross,
            panelsDown: strands / perPanel / panelsAcross,
            width,
            height,
            vertical,
            fromTop: up < 0,
            fromRight: right < 0,
            alternate: secondRuns < 0,
            alternatePanels,
          };
        }),
      ),
    )
    .filter((grid) => !grid.alternatePanels || grid.panelsDown > 1);

  let best: { grid: Grid; error: number } | undefined;
  for (const grid of layouts) {
    const error = errorBetween(generate(grid).nodes, nodes);
    // Fewer panels come first, so more have to be clearly better
    if (!best || error < best.error * 0.8) best = { grid, error };
  }
  if (best && best.error < close) return best.grid;

  // Each panel may start in a corner of its own. One row can't say which that is.
  return layouts
    .filter((g) => g.panelsAcross * g.panelsDown > 1 && g.columns > 1 && g.rows > 1)
    .map((grid) => findCorners(grid, nodes))
    .find((grid) => errorBetween(generate(grid).nodes, nodes) < close);
}

/** Choose the best corner for each panel, going by where the first one is */
function findCorners(grid: Grid, nodes: number[][]): Grid {
  const size = grid.columns * grid.rows;
  const matrix = align(generate(grid).nodes.slice(0, size), nodes.slice(0, size));
  const options = CORNERS.map((corner) => {
    const corners = patternCorners(grid).map(() => corner);
    const placed = generate({ ...grid, panelCorners: corners }).nodes;
    const errors = placed.map((p, i) =>
      vector(p).applyMatrix4(matrix).distanceTo(vector(nodes[i])),
    );
    return { corner, errors };
  });
  const corners = patternCorners(grid).map((_, panel) => {
    const errors = options.map((o) =>
      average(o.errors.slice(panel * size, (panel + 1) * size)),
    );
    return options[errors.indexOf(Math.min(...errors))].corner;
  });
  return { ...grid, panelCorners: corners };
}

function recogniseArc({ nodes, strands }: Model, size: number, close: number): Arc | undefined {
  if (strands.length !== 1 || nodes.length < 8) return undefined;
  const ends = vector(nodes[0]).distanceTo(vector(nodes[nodes.length - 1]));
  const gap = median(gapsBetween(nodes));
  const closed = ends < gap * 1.5;
  const build = (width: number, height: number, angle: number): Arc => ({
    type: "arc",
    width: Math.max(0.001, width),
    height: Math.max(0.001, height),
    angle: closed ? 360 : Math.min(359.9, Math.max(10, angle * 360)),
    lights: nodes.length,
    // The same thing seen from behind
    reverse: closed ? nodes[2][0] > nodes[0][0] : nodes[0][0] > nodes[nodes.length - 1][0],
  });
  const target = nodes.map((n) => n.map((v) => v / size));
  const differences = ([w, h, a]: number[]) => {
    const placed = generate(build(w, h, a)).nodes;
    const matrix = align(placed, target);
    return placed.flatMap((p, i) =>
      vector(p).applyMatrix4(matrix).sub(vector(target[i])).toArray(),
    );
  };
  const { inputs } = [0.25, 0.5, 0.75]
    .map((angle) => minimise(differences, [0.7, 0.5, angle], 30))
    .reduce((a, b) => (b.error < a.error ? b : a));
  const arc = build(inputs[0] * size, inputs[1] * size, inputs[2]);
  const tidy = {
    ...arc,
    width: round(arc.width),
    height: round(arc.height),
    angle: round(arc.angle, 1),
  };
  return errorBetween(generate(tidy).nodes, nodes) < close ? tidy : undefined;
}

/**
 * Work out which shape a model's lights make, with the same data order. Returns
 * `undefined` if it doesn't look like any of them.
 */
export function recognise(model: Model): Recognised | undefined {
  if (model.nodes.length < 4) return undefined;
  const size = sizeOf(model.nodes);
  if (!(size > 0)) return undefined;

  const gap = median(gapsBetween(model.nodes));
  const close = Math.min(size * CLOSE_FOR_SIZE, gap * CLOSE_FOR_GAP);

  // An arch can pass for a path with a lot of corners, and a straight line can pass
  // for a very flat arch
  const path = recognisePath(model, size, close);
  const arc = path?.points.length === 2 ? undefined : recogniseArc(model, size, close);
  // A path's points can be anywhere, so the model doesn't have to move
  if (path && !arc) return { shape: path, placement: model.placement };

  const flat = arc ?? recogniseDrops(model, size, close) ?? recogniseGrid(model, close);
  if (flat) return { shape: flat, placement: placementFor(flat, model) };
  const fitted = fitRound(model);
  if (fitted) return fitted;

  // Last, because lights in most other shapes are lined up too
  const drawing = findSquares(model.nodes);
  if (!drawing) return undefined;
  const smallest = Math.min(...drawing.gaps);
  if (errorBetween(generate(drawing).nodes, model.nodes) > smallest * 0.2) return undefined;
  return { shape: drawing, placement: placementFor(drawing, model) };
}
