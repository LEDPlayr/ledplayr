/**
 * Tracing a line of lights by clicking along the house on the layout page. Points are
 * clicked in the world's space; a model keeps its points in its own, moved and turned by
 * its placement.
 */
import type { Model } from "#lib/client/index.js";
import type { Path, Point } from "#lib/shapes/path.js";

import { Euler, Matrix4, Quaternion, Vector3 } from "three";

import { measure, shapeOf } from "#lib/shapes/shape.js";
import { countForSpacing } from "#lib/shapes/wire.js";

/** The most lights a traced line gets, however long it is */
export const MAX_LIGHTS = 5000;
/** How far apart a new line's lights are, the same as a new Line */
export const TRACE_SPACING = 0.04;

/** Points are kept to a tenth of a millimetre, without -0 */
const rounded = (point: number[]): Point => point.map((v) => Number(v.toFixed(4)) + 0) as Point;

function matrixOf({ placement }: Model): Matrix4 {
  return new Matrix4().compose(
    new Vector3(...placement.position),
    new Quaternion().setFromEuler(new Euler(...placement.rotation, "XYZ")),
    new Vector3(1, 1, 1),
  );
}

/** Where a point of `model`'s is in the world */
export const toWorld = (model: Model, point: Point): Point =>
  new Vector3(...point).applyMatrix4(matrixOf(model)).toArray();

/** Where a point in the world is in `model`'s own space */
export const toModel = (model: Model, point: Point): Point =>
  rounded(new Vector3(...point).applyMatrix4(matrixOf(model).invert()).toArray());

/** The traced line's shape, if `model` is one: only a path can be traced on from */
export function pathOf(model: Model | undefined): Path | undefined {
  const shape = model && shapeOf(model);
  return shape?.type === "path" ? shape : undefined;
}

/**
 * The line to show while tracing: the points clicked, carrying on from the end of the
 * model being traced on from, if there is one
 */
export function tracedLine(model: Model | undefined, points: Point[]): Point[] {
  const path = pathOf(model);
  const end = path?.points.at(-1);
  return model && end ? [toWorld(model, end), ...points] : points;
}

/**
 * A new line through points clicked in the world: its shape, relative to the first point,
 * and where that point is. It needs two points to be a line.
 */
export function newLine(points: Point[]): { shape: Path; position: Point } | undefined {
  if (points.length < 2) return undefined;
  const start = new Vector3(...points[0]);
  const shape: Path = {
    type: "path",
    points: points.map((p) => rounded(new Vector3(...p).sub(start).toArray())),
    closed: false,
    smooth: false,
    lights: 1,
    reverse: false,
  };
  const lights = countForSpacing(measure(shape)[0].length, false, TRACE_SPACING);
  return { shape: { ...shape, lights: Math.min(MAX_LIGHTS, lights) }, position: points[0] };
}

/**
 * `path`, `model`'s shape, carried on through points clicked in the world, with its lights
 * the same distance apart as they were
 */
export function extendPath(model: Model, path: Path, points: Point[]): Path {
  const [before] = measure(path);
  const gap = path.lights > 1 ? before.length / (path.lights - 1) : TRACE_SPACING;
  const next = { ...path, points: [...path.points, ...points.map((p) => toModel(model, p))] };
  const lights = countForSpacing(measure(next)[0].length, next.closed, gap);
  return { ...next, lights: Math.min(MAX_LIGHTS, lights) };
}
