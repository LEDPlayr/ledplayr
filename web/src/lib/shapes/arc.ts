import type { Wire } from "#lib/shapes/wire.js";

import { MathUtils, Vector3 } from "three";

/** Part of a circle standing upright, or all of it. See `docs/internals/Layout.md`. */
export interface Arc {
  type: "arc";
  /** The size of what's drawn, not of the whole circle, in metres */
  width: number;
  height: number;
  /** How much of a circle it is, in degrees. 180 is an arch. */
  angle: number;
  lights: number;
  /** Start from the right, or for a circle, go the other way round */
  reverse: boolean;
}

const STEPS = 256;

/** How big this much of a circle with a radius of 1 is, and how far below its top
 * the middle of the circle is */
function unitSize(angle: number) {
  const half = MathUtils.degToRad(Math.min(360, angle) / 2);
  return {
    half,
    width: 2 * (half >= Math.PI / 2 ? 1 : Math.sin(half)),
    height: 1 - Math.cos(half),
  };
}

export function arcWire({ width, height, angle, reverse }: Arc): Wire {
  const unit = unitSize(angle);
  const closed = angle >= 360;
  // Part of a circle runs from left to right. A whole one starts at the bottom, and
  // goes up the left first.
  const points = Array.from({ length: STEPS + 1 }, (_, i) => {
    const a = -unit.half + (2 * unit.half * i) / STEPS;
    return new Vector3(
      (Math.sin(a) * width) / unit.width,
      height + ((Math.cos(a) - 1) * height) / unit.height,
      0,
    );
  });
  return { points: reverse ? points.reverse() : points, closed };
}

/** How high up the widest part is */
export function widestHeight({ angle, height }: Arc): number {
  return angle <= 180 ? 0 : height - height / unitSize(angle).height;
}
