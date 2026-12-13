import type { Wire } from "#lib/shapes/wire.js";

import { CatmullRomCurve3, MathUtils, Vector3 } from "three";

import { distances } from "#lib/shapes/wire.js";

/** A point on the side of the shape, in metres */
export interface OutlinePoint {
  height: number;
  radius: number;
}

export type Winding =
  | { type: "spiral"; turns: number; lights: number }
  /** `counts` is the lights in each one, in data order */
  | { type: "rings" | "strands"; counts: number[] };

/** An outline turned around a vertical axis. See `docs/internals/Layout.md`. */
export interface Round {
  type: "round";
  /** From bottom to top */
  outline: OutlinePoint[];
  /** Join the outline with curves instead of straight lines */
  smooth: boolean;
  /** Where it starts, in degrees. 0 is the front, and 90 is the right as seen
   * from the front. */
  start: number;
  /** How far round it goes, in degrees. Spirals ignore this. */
  sweep: number;
  /** Front-to-back size as a fraction of the width */
  depth: number;
  winding: Winding;
  fromTop: boolean;
  /** Which way it runs, seen from above */
  clockwise: boolean;
  /** Run every other ring or strand the opposite way */
  alternate: boolean;
}

const STEPS_PER_TURN = 128;
const STEPS_PER_OUTLINE = 64;
/** Anything narrower than this is a point, in metres */
const CLOSED_RADIUS = 0.001;

/** A position on the surface, at an angle in degrees */
export function surfacePoint(
  { height, radius }: OutlinePoint,
  depth: number,
  angle: number,
): Vector3 {
  const a = MathUtils.degToRad(angle);
  return new Vector3(radius * Math.sin(a), height, radius * depth * Math.cos(a));
}

/**
 * The outline as a function of the distance along it, from 0 at the bottom to 1
 * at the top. Going by distance rather than height keeps turns evenly spaced
 * where the surface is nearly flat, such as the top of a dome.
 */
function outlineAt({ outline, smooth }: Round): (t: number) => OutlinePoint {
  let points = outline.map((p) => new Vector3(p.radius, p.height, 0));
  if (smooth && points.length > 2) {
    const steps = STEPS_PER_OUTLINE * (points.length - 1);
    points = new CatmullRomCurve3(points, false, "centripetal").getPoints(steps);
    // A curve can overshoot where the outline closes
    for (const p of points) p.x = Math.max(0, p.x);
  }
  const along = distances(points);
  const length = along[along.length - 1];

  return (t) => {
    const distance = MathUtils.clamp(t, 0, 1) * length;
    const i = Math.max(
      1,
      along.findIndex((d) => d >= distance),
    );
    const step = along[i] - along[i - 1];
    const p = points[i - 1].clone();
    if (step > 0) p.lerp(points[i], (distance - along[i - 1]) / step);
    return { radius: p.x, height: p.y };
  };
}

/** How far up each ring is, from 0 to 1. An end that closes to a point doesn't
 * get one, as all its lights would be in the same place. */
function ringPositions(count: number, at: (t: number) => OutlinePoint): number[] {
  const below = at(0).radius < CLOSED_RADIUS ? 1 : 0;
  const above = at(1).radius < CLOSED_RADIUS ? 1 : 0;
  const gaps = count - 1 + below + above;
  return Array.from({ length: count }, (_, i) => (gaps > 0 ? (i + below) / gaps : 0));
}

function sample(steps: number, point: (t: number) => Vector3): Vector3[] {
  return Array.from({ length: steps + 1 }, (_, i) => point(i / steps));
}

/** A spiral's lights with the same angle between each, which is how xLights
 * spaces them */
export function spiralByAngle(shape: Round, turns: number, lights: number): Vector3[] {
  const at = outlineAt(shape);
  const degrees = turns * (shape.clockwise ? -360 : 360);
  return Array.from({ length: lights }, (_, i) => {
    const t = i / Math.max(1, lights - 1);
    const p = at(shape.fromTop ? 1 - t : t);
    return surfacePoint(p, shape.depth, shape.start + t * degrees);
  });
}

/** The wire for each strand, in data order */
export function roundWires(shape: Round): Wire[] {
  const { winding, depth, start, fromTop, clockwise, alternate } = shape;
  const at = outlineAt(shape);

  if (winding.type === "spiral") {
    const degrees = winding.turns * (clockwise ? -360 : 360);
    const steps = Math.ceil(winding.turns * STEPS_PER_TURN) + STEPS_PER_OUTLINE;
    const points = sample(steps, (t) =>
      surfacePoint(at(fromTop ? 1 - t : t), depth, start + t * degrees),
    );
    return [{ points, closed: false }];
  }

  const full = shape.sweep >= 360;
  const sweep = Math.min(360, shape.sweep);
  const count = winding.counts.length;
  // Going the other way round a full circle starts in the same place. Going the
  // other way along part of one starts at the far end.
  const angleAt = (t: number, reverse: boolean) => {
    if (!reverse) return start + t * sweep;
    return full ? start - t * sweep : start + (1 - t) * sweep;
  };

  if (winding.type === "rings") {
    const positions = ringPositions(count, at);
    if (fromTop) positions.reverse();
    return positions.map((position, i) => {
      const reverse = clockwise !== (alternate && i % 2 === 1);
      const ring = at(position);
      const points = sample(STEPS_PER_TURN, (t) =>
        surfacePoint(ring, depth, angleAt(t, reverse)),
      );
      return { points, closed: full };
    });
  }

  return winding.counts.map((_, i) => {
    const gaps = full ? count : count - 1;
    const angle = angleAt(gaps > 0 ? i / gaps : 0.5, clockwise);
    const down = fromTop !== (alternate && i % 2 === 1);
    const steps = STEPS_PER_OUTLINE * shape.outline.length;
    const points = sample(steps, (t) => surfacePoint(at(down ? 1 - t : t), depth, angle));
    return { points, closed: false };
  });
}

export function roundCounts({ winding }: Round): number[] {
  return winding.type === "spiral" ? [winding.lights] : winding.counts;
}

export function setRoundCounts(shape: Round, counts: number[]): Round {
  const { winding } = shape;
  if (winding.type === "spiral") {
    return { ...shape, winding: { ...winding, lights: counts[0] } };
  }
  return { ...shape, winding: { ...winding, counts } };
}

/** Change how the lights run, keeping about the same number of them */
export function changeWinding(shape: Round, type: Winding["type"]): Round {
  const { winding } = shape;
  if (winding.type === type) return shape;
  const total = roundCounts(shape).reduce((a, b) => a + b, 0);

  if (type === "spiral") {
    const turns = winding.type === "rings" ? winding.counts.length : 8;
    return { ...shape, winding: { type, turns, lights: total } };
  }
  const turns = winding.type === "spiral" ? winding.turns : 8;
  const strands = Math.min(total, Math.max(2, Math.round(turns)));
  const each = Math.round(total / strands);
  return { ...shape, winding: { type, counts: Array<number>(strands).fill(each) } };
}

/** Change how far round it goes, keeping the middle where it is */
export function changeSweep(shape: Round, sweep: number): Round {
  const start = MathUtils.euclideanModulo(shape.start + (shape.sweep - sweep) / 2, 360);
  return { ...shape, sweep, start };
}

/** Add a point half-way along the longest part of the outline */
export function addOutlinePoint({ outline }: Round): OutlinePoint[] {
  const gaps = outline
    .slice(1)
    .map((p, i) => Math.hypot(p.height - outline[i].height, p.radius - outline[i].radius));
  const longest = gaps.indexOf(Math.max(...gaps));
  const [a, b] = outline.slice(longest, longest + 2);
  const middle = { height: (a.height + b.height) / 2, radius: (a.radius + b.radius) / 2 };
  return outline.toSpliced(longest + 1, 0, middle);
}

function round(settings: Partial<Round> & Pick<Round, "outline" | "winding">): Round {
  return {
    type: "round",
    smooth: false,
    // Begins at the back, so part of a circle faces the front
    start: 180,
    sweep: 360,
    depth: 1,
    fromTop: false,
    clockwise: false,
    alternate: false,
    ...settings,
  };
}

/** An outline that follows a circle, from an angle up to the top */
function circle(radius: number, from: number, points: number): OutlinePoint[] {
  const bottom = Math.sin(MathUtils.degToRad(from));
  const tidy = (v: number) => Number(v.toFixed(4));
  return Array.from({ length: points }, (_, i) => {
    const a = MathUtils.degToRad(from + ((90 - from) * i) / (points - 1));
    return {
      height: tidy(radius * (Math.sin(a) - bottom)),
      radius: tidy(radius * Math.cos(a)),
    };
  });
}

export const ROUND_PRESETS: { name: string; shape: Round }[] = [
  {
    name: "Cone",
    shape: round({
      outline: [
        { height: 0, radius: 0.4 },
        { height: 1.5, radius: 0.03 },
      ],
      winding: { type: "spiral", turns: 8, lights: 100 },
    }),
  },
  {
    name: "Cylinder",
    shape: round({
      outline: [
        { height: 0, radius: 0.15 },
        { height: 1.5, radius: 0.15 },
      ],
      winding: { type: "spiral", turns: 10, lights: 100 },
    }),
  },
  {
    name: "Dome",
    shape: round({
      outline: circle(0.5, 0, 4),
      smooth: true,
      winding: { type: "strands", counts: Array<number>(8).fill(12) },
    }),
  },
  {
    name: "Sphere",
    shape: round({
      outline: circle(0.3, -90, 7),
      smooth: true,
      winding: { type: "rings", counts: Array<number>(7).fill(15) },
    }),
  },
];
