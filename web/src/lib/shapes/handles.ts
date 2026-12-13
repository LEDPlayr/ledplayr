import type { Point } from "#lib/shapes/path.js";
import type { Round } from "#lib/shapes/round.js";
import type { Shape } from "#lib/shapes/shape.js";

import { Vector3 } from "three";

import { arcWire, widestHeight } from "#lib/shapes/arc.js";
import { pathWire } from "#lib/shapes/path.js";
import { roundWires, surfacePoint } from "#lib/shapes/round.js";

/** Something to drag that changes a shape's settings. Positions are relative to
 * the model. */
export interface Handle {
  position: Vector3;
  /** Which way the surfaces it can slide along face, with the best one first. The
   * next is used when the camera sees that edge-on. */
  normals: Vector3[];
  /** `snap` rounds a distance to whatever steps the user wants */
  move: (to: Vector3, snap: (v: number) => number) => Shape;
  /** It can go anywhere, so it can be put on the house */
  onSurface?: boolean;
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

/** The smallest a shape can be dragged to, in metres */
const MIN_SIZE = 0.01;

function pointHandles(points: Point[], change: (points: Point[]) => Shape): Handle[] {
  return points.map((point, i) => ({
    position: new Vector3(...point),
    // Straight on to whichever way the user is looking, so a path can go round
    // corners
    normals: [Z, X, Y],
    onSurface: true,
    move: (to, snap) => change(points.with(i, [snap(to.x), snap(to.y), snap(to.z)])),
  }));
}

/** Handles for the size of something flat, which stays centred on the model */
function sizeHandles(
  shape: Extract<Shape, { width: number; height: number }>,
  side: number,
): Handle[] {
  return [
    {
      position: new Vector3(shape.width / 2, side, 0),
      normals: [Z, Y],
      move: (to, snap) => ({ ...shape, width: Math.max(MIN_SIZE, snap(to.x * 2)) }),
    },
    {
      position: new Vector3(0, shape.height, 0),
      normals: [Z, X],
      move: (to, snap) => ({ ...shape, height: Math.max(MIN_SIZE, snap(to.y)) }),
    },
  ];
}

/** Handles for the outline of a round shape, on the side that's at an angle */
function outlineHandles(shape: Round, angle: number): Handle[] {
  const outwards = surfacePoint({ height: 0, radius: 1 }, shape.depth, angle);
  const side = outwards.clone().cross(Y).normalize();
  return shape.outline.map((point, i) => ({
    position: surfacePoint(point, shape.depth, angle),
    normals: [side, Y],
    move: (to, snap) => {
      const radius = to.dot(outwards) / outwards.lengthSq();
      const next = { height: snap(to.y), radius: Math.max(0, snap(radius * 2) / 2) };
      return { ...shape, outline: shape.outline.with(i, next) };
    },
  }));
}

/** `angle` is the right-hand side of the model as the user sees it, in degrees */
export function handlesOf(shape: Shape, angle: number): Handle[] {
  switch (shape.type) {
    case "path":
    case "drops":
      return pointHandles(shape.points, (points) => ({ ...shape, points }));
    case "arc":
      return sizeHandles(shape, widestHeight(shape));
    case "grid":
      return sizeHandles(shape, shape.height / 2);
    case "round":
      return outlineHandles(shape, angle);
    case "drawing":
      return [];
  }
}

/** A line showing what the handles are changing */
export function guideOf(shape: Shape, angle: number): Vector3[] {
  switch (shape.type) {
    case "drawing":
      return [];
    case "path":
      return pathWire(shape).points;
    case "drops":
      return shape.points.map((p) => new Vector3(...p));
    case "arc":
      return arcWire(shape).points;
    case "grid": {
      const x = shape.width / 2;
      const corners = [
        [-x, 0],
        [x, 0],
        [x, shape.height],
        [-x, shape.height],
        [-x, 0],
      ];
      return corners.map(([cx, cy]) => new Vector3(cx, cy, 0));
    }
    case "round": {
      const winding = { type: "strands" as const, counts: [1] };
      return roundWires({ ...shape, winding, start: angle, sweep: 360 })[0].points;
    }
  }
}
