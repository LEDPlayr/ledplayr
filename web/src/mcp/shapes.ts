/** Models made from a few measurements, as the shapes the layout editor uses */
import type { Model } from "#lib/client/index.js";
import type { Shape } from "#lib/shapes/shape.js";

import { MathUtils } from "three";
import { z } from "zod";

import { generate } from "#lib/shapes/shape.js";
import { newId } from "#lib/utils.js";

const metres = z.number().positive().max(1000);
const lights = z.number().int().min(1).max(20_000);
export const point = z
  .tuple([z.number(), z.number(), z.number()])
  .describe("[x, y, z] in metres: x to the right, y up, z towards the viewer");

const shapeInput = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("path").describe("Lights along a line, such as a roof or window"),
    points: z.array(point).min(2),
    lights,
    closed: z.boolean().default(false),
    smooth: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("arc").describe("An arch, or a circle of 360 degrees, standing up"),
    width: metres,
    height: metres,
    angle: z.number().min(1).max(360).default(180),
    lights,
  }),
  z.object({
    type: z.literal("grid").describe("A matrix, starting at the bottom left"),
    columns: z.number().int().min(1).max(1000),
    rows: z.number().int().min(1).max(1000),
    width: metres,
    height: metres,
    vertical: z.boolean().default(false).describe("Wired in columns, not rows"),
    from_top: z.boolean().default(false),
    alternate: z.boolean().default(true).describe("Every other row runs back the other way"),
  }),
  z.object({
    type: z.literal("tree").describe("A cone, standing on its position"),
    height: metres,
    radius: metres.describe("At the bottom"),
    top_radius: z.number().min(0).max(1000).default(0.03),
    winding: z.union([
      z.object({ spiral_turns: z.number().positive(), lights }),
      z.object({
        strands: z.number().int().min(1).max(500),
        lights_per_strand: lights,
      }),
    ]),
  }),
  z.object({
    type: z.literal("drops").describe("Icicles: drops hanging from a line"),
    points: z.array(point).min(2),
    counts: z.array(lights).min(1).describe("The lights in each drop"),
    gap: metres.describe("Between the lights in a drop"),
  }),
]);

function toShape(input: z.infer<typeof shapeInput>): Shape {
  switch (input.type) {
    case "path":
      return { ...input, reverse: false };
    case "arc":
      return { ...input, reverse: false };
    case "grid": {
      const { type, columns, rows, width, height, vertical, alternate } = input;
      return {
        type,
        columns,
        rows,
        width,
        height,
        vertical,
        alternate,
        panelsAcross: 1,
        panelsDown: 1,
        fromTop: input.from_top,
        fromRight: false,
        alternatePanels: false,
      };
    }
    case "tree": {
      const { winding } = input;
      return {
        type: "round",
        outline: [
          { height: 0, radius: input.radius },
          { height: input.height, radius: input.top_radius },
        ],
        smooth: false,
        start: 0,
        sweep: 360,
        depth: 1,
        winding:
          "strands" in winding
            ? {
                type: "strands",
                counts: Array<number>(winding.strands).fill(winding.lights_per_strand),
              }
            : { type: "spiral", turns: winding.spiral_turns, lights: winding.lights },
        fromTop: false,
        clockwise: false,
        alternate: false,
      };
    }
    case "drops":
      return { ...input, reverse: false, fromBottom: false, alternate: false };
  }
}

export const modelInput = z.object({
  name: z.string().trim().min(1),
  shape: shapeInput,
  position: point.default([0, 0, 0]),
  rotation: z
    .tuple([z.number(), z.number(), z.number()])
    .default([0, 0, 0])
    .describe("Degrees around x, y and z"),
  channels_per_light: z.union([z.literal(1), z.literal(3), z.literal(4)]).default(3),
});

export const toRadians = ([x, y, z]: [number, number, number]): [number, number, number] => [
  MathUtils.degToRad(x),
  MathUtils.degToRad(y),
  MathUtils.degToRad(z),
];

export function buildModel(input: z.infer<typeof modelInput>): Model {
  const shape = toShape(input.shape);
  return {
    id: newId(),
    name: input.name,
    channels_per_node: input.channels_per_light,
    shape: shape as unknown as Model["shape"],
    ...generate(shape),
    placement: { position: input.position, rotation: toRadians(input.rotation) },
    submodels: [],
  };
}
