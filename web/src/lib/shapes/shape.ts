import type { Model } from "#lib/client/index.js";
import type { Arc } from "#lib/shapes/arc.js";
import type { Drawing } from "#lib/shapes/drawing.js";
import type { Grid } from "#lib/shapes/grid.js";
import type { Drops, Path, Point } from "#lib/shapes/path.js";
import type { Round } from "#lib/shapes/round.js";
import type { Wire } from "#lib/shapes/wire.js";

import { arcWire } from "#lib/shapes/arc.js";
import { drawingNodes } from "#lib/shapes/drawing.js";
import { gridCounts, gridWires, panelCorners, patternCorners } from "#lib/shapes/grid.js";
import { dropWires, pathWire } from "#lib/shapes/path.js";
import { ROUND_PRESETS, roundCounts, roundWires, setRoundCounts } from "#lib/shapes/round.js";
import { placeLights, wireLength } from "#lib/shapes/wire.js";

/** The settings a model's lights are generated from */
export type Shape = Path | Arc | Round | Grid | Drops | Drawing;

/** A shape with lights that are spaced out along wires, instead of one by one */
export type WiredShape = Exclude<Shape, Drawing>;

const TYPES: unknown[] = [
  "path",
  "arc",
  "round",
  "grid",
  "drops",
  "drawing",
] satisfies Shape["type"][];

/** The shape a model was made with. The server stores these without looking at
 * them. */
export function shapeOf(model: Model): Shape | undefined {
  const shape = model.shape as { type?: unknown } | null | undefined;
  return TYPES.includes(shape?.type) ? (shape as Shape) : undefined;
}

/** The wire for each strand, in data order */
function wiresOf(shape: WiredShape): Wire[] {
  switch (shape.type) {
    case "path":
      return [pathWire(shape)];
    case "arc":
      return [arcWire(shape)];
    case "round":
      return roundWires(shape);
    case "grid":
      return gridWires(shape);
    case "drops":
      return dropWires(shape);
  }
}

/** The lights in each strand */
export function countsOf(shape: Shape): number[] {
  switch (shape.type) {
    case "path":
    case "arc":
      return [shape.lights];
    case "round":
      return roundCounts(shape);
    case "grid":
      return gridCounts(shape);
    case "drops":
      return shape.counts;
    case "drawing":
      return [shape.lights.length];
  }
}

/** Grids and drawings have no counts of their own to set */
export function setCounts<S extends Exclude<WiredShape, Grid>>(shape: S, counts: number[]): S {
  switch (shape.type) {
    case "path":
    case "arc":
      return { ...shape, lights: counts[0] };
    case "round":
      return { ...shape, ...setRoundCounts(shape, counts) };
    case "drops":
      return { ...shape, counts };
  }
}

/** What each strand of a shape is called */
export function strandName(shape: Shape | undefined): string {
  if (shape?.type === "grid") return shape.vertical ? "column" : "row";
  if (shape?.type === "round" && shape.winding.type === "rings") return "ring";
  return shape?.type === "drops" ? "drop" : "strand";
}

/**
 * What decides where each light goes in the data. `strands` is what the strands
 * are, and `order` is how they're arranged. If neither changes, light 5 of strand 2
 * is still in the same part of the shape.
 */
export function dataOrder(shape: Shape): { strands: string; order: string } {
  const join = (...flags: (boolean | number | string)[]) => flags.join();
  switch (shape.type) {
    case "path":
    case "arc":
      return { strands: shape.type, order: join(shape.reverse) };
    case "round":
      return {
        strands: `round ${shape.winding.type}`,
        order: join(shape.fromTop, shape.clockwise, shape.alternate),
      };
    case "grid": {
      const { vertical, columns, rows, panelsAcross, panelsDown } = shape;
      // With more than one panel, adding to the first moves all the others along
      const perPanel = panelsAcross * panelsDown > 1 ? (vertical ? columns : rows) : 0;
      const pattern = patternCorners(shape);
      const unusual = panelCorners(shape).map((c, i) => (c === pattern[i] ? "" : `${i} ${c}`));
      return {
        strands: `grid ${vertical}`,
        order: join(
          shape.fromTop,
          shape.fromRight,
          shape.alternate,
          shape.alternatePanels && panelsDown > 1,
          panelsAcross,
          perPanel,
          ...unusual.filter(Boolean),
        ),
      };
    }
    case "drops":
      return {
        strands: shape.type,
        order: join(shape.reverse, shape.fromBottom, shape.alternate),
      };
    case "drawing":
      return { strands: shape.type, order: "" };
  }
}

/** To the nearest micrometre, which is as much as the server keeps */
const tidy = (v: number) => Math.round(v * 1e6) / 1e6 || 0;

export function generate(shape: Shape): Pick<Model, "nodes" | "strands"> {
  const strands = [...countsOf(shape)];
  if (shape.type === "drawing") {
    return { nodes: drawingNodes(shape).map((n) => n.map(tidy)), strands };
  }
  const nodes = wiresOf(shape).flatMap((wire, i) =>
    placeLights(wire, strands[i]).map((p) => p.toArray().map(tidy)),
  );
  return { nodes, strands };
}

/** The length of each strand, and whether it joins back up */
export function measure(shape: WiredShape): { length: number; closed: boolean }[] {
  return wiresOf(shape).map((w) => ({ length: wireLength(w), closed: w.closed }));
}

export function scaleShape<S extends Shape>(shape: S, factor: number): S {
  const scalePoints = (points: Point[]) =>
    points.map(([x, y, z]): Point => [x * factor, y * factor, z * factor]);

  switch (shape.type) {
    case "path":
      return { ...shape, points: scalePoints(shape.points) };
    case "drops":
      return { ...shape, points: scalePoints(shape.points), gap: shape.gap * factor };
    case "drawing": {
      const [x, y, z] = shape.gaps;
      return { ...shape, gaps: [x * factor, y * factor, z * factor] };
    }
    case "arc":
    case "grid":
      return { ...shape, width: shape.width * factor, height: shape.height * factor };
    case "round":
      return {
        ...shape,
        outline: shape.outline.map((p) => ({
          height: p.height * factor,
          radius: p.radius * factor,
        })),
      };
  }
}

function path(points: Point[], lights: number, closed = false): Path {
  return { type: "path", points, closed, smooth: false, lights, reverse: false };
}

function star(radius: number, points: number): Point[] {
  return Array.from({ length: points * 2 }, (_, i) => {
    const r = i % 2 === 0 ? radius : radius * 0.4;
    const a = (i * Math.PI) / points;
    return [tidy(r * Math.sin(a)), tidy(radius + r * Math.cos(a)), 0];
  });
}

const arc = { type: "arc" as const, reverse: false };

/** Starting points for new models */
export const PRESETS: { name: string; shape: Shape }[] = [
  {
    name: "Line",
    shape: path(
      [
        [-1, 0, 0],
        [1, 0, 0],
      ],
      50,
    ),
  },
  {
    name: "Frame",
    shape: path(
      [
        [-0.5, 0, 0],
        [-0.5, 2, 0],
        [0.5, 2, 0],
        [0.5, 0, 0],
      ],
      100,
    ),
  },
  { name: "Star", shape: path(star(0.4, 5), 50, true) },
  { name: "Arch", shape: { ...arc, width: 1.5, height: 0.75, angle: 180, lights: 50 } },
  { name: "Circle", shape: { ...arc, width: 0.8, height: 0.8, angle: 360, lights: 50 } },
  ...ROUND_PRESETS,
  {
    name: "Matrix",
    shape: {
      type: "grid",
      columns: 16,
      rows: 16,
      panelsAcross: 1,
      panelsDown: 1,
      width: 0.15,
      height: 0.15,
      vertical: false,
      fromTop: true,
      fromRight: false,
      alternate: true,
      alternatePanels: false,
    },
  },
  {
    name: "Icicles",
    shape: {
      type: "drops",
      points: [
        [-1.5, 0.6, 0],
        [1.5, 0.6, 0],
      ],
      counts: Array.from({ length: 20 }, (_, i) => [3, 5, 4, 7][i % 4]),
      gap: 0.1,
      reverse: false,
      fromBottom: false,
      alternate: false,
    },
  },
  {
    name: "Drawing",
    // Somewhere to start from
    shape: { type: "drawing", gaps: [0.03, 0.03, 0.05], lights: [{ id: 0, at: [0, 0, 0] }] },
  },
];
