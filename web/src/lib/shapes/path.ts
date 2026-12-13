import type { Wire } from "#lib/shapes/wire.js";

import { CatmullRomCurve3, Vector3 } from "three";

import { distances, wireLength } from "#lib/shapes/wire.js";

/** A position relative to the model, in metres */
export type Point = [number, number, number];

/** Lights along a line through some points. See `docs/internals/Layout.md`. */
export interface Path {
  type: "path";
  points: Point[];
  /** Join the last point back to the first */
  closed: boolean;
  /** Join the points with curves instead of straight lines */
  smooth: boolean;
  lights: number;
  /** Start from the last point */
  reverse: boolean;
  /** Parts of the line with no lights, where part 0 goes from the first point to
   * the second */
  unlit?: number[];
}

/** A row of lines hanging down from a path, such as icicles */
export interface Drops {
  type: "drops";
  points: Point[];
  /** The lights in each drop, in data order */
  counts: number[];
  /** The distance between lights in a drop, in metres */
  gap: number;
  /** Start from the last point */
  reverse: boolean;
  fromBottom: boolean;
  /** Run every other drop the opposite way */
  alternate: boolean;
}

const STEPS_PER_PART = 32;

export function pathWire({
  points,
  closed,
  smooth,
  reverse,
  unlit = [],
}: Pick<Path, "points" | "closed" | "smooth" | "reverse" | "unlit">): Wire {
  const vectors = points.map((p) => new Vector3(...p));
  const joined = closed && points.length > 2;
  const parts = joined ? points.length : points.length - 1;
  let line = joined ? [...vectors, vectors[0].clone()] : vectors;
  let steps = 1;
  if (smooth && points.length > 2) {
    steps = STEPS_PER_PART;
    line = new CatmullRomCurve3(vectors, joined, "centripetal").getPoints(parts * steps);
  }

  const along = distances(line);
  const length = along.at(-1) ?? 0;
  const dark = unlit
    .filter((part) => part >= 0 && part < parts)
    .map((part): [number, number] => {
      const [from, to] = [along[part * steps], along[(part + 1) * steps]];
      return reverse ? [length - to, length - from] : [from, to];
    });
  return {
    points: reverse ? line.reverse() : line,
    closed: joined,
    ...(dark.length > 0 && { unlit: dark }),
  };
}

/** Change which parts are unlit when a point is added at `index` or removed from it */
export function shiftUnlit(unlit: number[], index: number, added: boolean): number[] {
  if (added) {
    // The part it splits in two keeps its lights, or doesn't, on both sides
    return unlit.flatMap((p) => (p < index - 1 ? [p] : p === index - 1 ? [p, p + 1] : [p + 1]));
  }
  return unlit.flatMap((p) => (p < index ? [p] : p === index ? [] : [p - 1]));
}

/** The wire for each drop, in data order */
export function dropWires({
  points,
  counts,
  gap,
  reverse,
  fromBottom,
  alternate,
}: Drops): Wire[] {
  const { points: line } = pathWire({ points, reverse, closed: false, smooth: false });
  const along = distances(line);
  const length = along[along.length - 1];

  return counts.map((count, i) => {
    const distance = counts.length > 1 ? (i / (counts.length - 1)) * length : 0;
    const next = Math.max(
      1,
      along.findIndex((d) => d >= distance - 1e-9),
    );
    const step = along[next] - along[next - 1];
    const top = line[next - 1].clone();
    if (step > 0) top.lerp(line[next], Math.min(1, (distance - along[next - 1]) / step));

    const bottom = top.clone().add(new Vector3(0, -gap * (count - 1), 0));
    const up = fromBottom !== (alternate && i % 2 === 1);
    return { points: up ? [bottom, top] : [top, bottom], closed: false };
  });
}

/** The distance between drops, or `undefined` if there's only one */
export function dropSpacing({ points, counts }: Drops): number | undefined {
  if (counts.length < 2) return undefined;
  const wire = pathWire({ points, closed: false, smooth: false, reverse: false });
  return wireLength(wire) / (counts.length - 1);
}

/** Add a point half-way along the longest part of a path */
export function addPoint(points: Point[], closed: boolean): Point[] {
  const ends = closed ? [...points, points[0]] : points;
  const lengths = ends
    .slice(1)
    .map((p, i) => new Vector3(...p).distanceTo(new Vector3(...ends[i])));
  const longest = lengths.indexOf(Math.max(...lengths));
  const [a, b] = [ends[longest], ends[longest + 1]];
  const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  return points.toSpliced(longest + 1, 0, middle);
}

/** Repeat a few numbers until there are enough */
export function repeatPattern(pattern: number[], length: number): number[] {
  return Array.from({ length }, (_, i) => pattern[i % pattern.length]);
}
