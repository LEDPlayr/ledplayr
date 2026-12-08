import type { Model } from "#lib/client/index.js";
import type { OutlinePoint, Round } from "#lib/shapes/round.js";

import { MathUtils } from "three";

import { roundCounts, roundWires } from "#lib/shapes/round.js";
import { placeLights, wireLength } from "#lib/shapes/wire.js";

/** The settings a model's lights are generated from */
export type Shape = Round;

/** The shape a model was made with. The server stores these without looking at
 * them. */
export function shapeOf(model: Model): Shape | undefined {
  const shape = model.shape as { type?: unknown } | null | undefined;
  return shape?.type === "round" ? (shape as Round) : undefined;
}

/** To the nearest micrometre, which is as much as the server keeps */
const tidy = (v: number) => Math.round(v * 1e6) / 1e6 || 0;

export function generate(shape: Shape): Pick<Model, "nodes" | "strands"> {
  const strands = [...roundCounts(shape)];
  const nodes = roundWires(shape).flatMap((wire, i) =>
    placeLights(wire, strands[i]).map((p) => p.toArray().map(tidy)),
  );
  return { nodes, strands };
}

/** The length of each strand, and whether it joins back up */
export function measure(shape: Shape): { length: number; closed: boolean }[] {
  return roundWires(shape).map((w) => ({ length: wireLength(w), closed: w.closed }));
}

export function scaleShape(shape: Shape, factor: number): Shape {
  const outline = shape.outline.map((p) => ({
    height: p.height * factor,
    radius: p.radius * factor,
  }));
  return { ...shape, outline };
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
  return Array.from({ length: points }, (_, i) => {
    const a = MathUtils.degToRad(from + ((90 - from) * i) / (points - 1));
    return {
      height: tidy(radius * (Math.sin(a) - bottom)),
      radius: tidy(radius * Math.cos(a)),
    };
  });
}

/** Starting points for new models */
export const PRESETS: { name: string; shape: Shape }[] = [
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
