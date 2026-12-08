import type { Model, Placement } from "#lib/client/index.js";
import type { Round } from "#lib/shapes/round.js";

import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from "three";

import { align, minimise } from "#lib/shapes/align.js";
import { addOutlinePoint, ROUND_PRESETS, spiralByAngle } from "#lib/shapes/round.js";
import { generate, scaleShape } from "#lib/shapes/shape.js";

interface Fit {
  shape: Round;
  /** The sum of the squares of how far each light is from where it was */
  error: number;
}

const MAX_OUTLINE = 5;
/** A small model can't say much about its outline */
const LIGHTS_PER_POINT = 5;
/** Anything more complicated has to bring the error down to this much of it... */
const WORTHWHILE = 0.5;
/** ...unless the lights are already this close, as a fraction of the model's size */
const CLOSE_ENOUGH = 0.005;
/** A full circle of strands is recognised to within this many degrees */
const FULL_CIRCLE = 3;

/** Enough turns for the last one not to say much about the outline */
const MANY_TURNS = 10;
/** A typical light can be this far out, as a fraction of the model's size */
const RECOGNISABLE = 0.1;
/** Strands or rings that go round less than this aren't really round, in degrees */
const MIN_SWEEP = 45;
/** A spiral with fewer turns than this is just a bend */
const MIN_TURNS = 0.9;

const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const round = (value: number, digits: number) => Number(value.toFixed(digits));

/**
 * Places a shape's lights in the way to compare them. Some of xLights' spirals
 * have the same angle between lights instead of the same distance, and comparing
 * them like that finds the right surface and number of turns.
 */
type Lights = (shape: Round) => number[][];
const byDistance: Lights = (shape) => generate(shape).nodes;
const byAngle: Lights = (shape) =>
  shape.winding.type === "spiral"
    ? spiralByAngle(shape, shape.winding.turns, shape.winding.lights).map((p) => p.toArray())
    : byDistance(shape);

interface Target {
  /** May be fewer than the shape has, as any after these are ignored */
  nodes: number[][];
  lights: Lights;
}

/** The turn and move that best lines a shape up with its target */
function lineUp(shape: Round, { nodes, lights }: Target): Matrix4 {
  return align(lights(shape).slice(0, nodes.length), nodes);
}

/** How far each light is from its target in each direction, once lined up */
function differences(shape: Round, { nodes, lights }: Target): number[] {
  const placed = lights(shape).slice(0, nodes.length);
  const matrix = align(placed, nodes);
  return placed.flatMap(([x, y, z], i) => {
    const p = new Vector3(x, y, z).applyMatrix4(matrix);
    return [p.x - nodes[i][0], p.y - nodes[i][1], p.z - nodes[i][2]];
  });
}

const errorOf = (shape: Round, target: Target) =>
  differences(shape, target).reduce((a, d) => a + d * d, 0);

/** Adjust everything about a shape that's a matter of degree */
function refine(shape: Round, target: Target, steps: number): Fit {
  const { winding, outline } = shape;
  const oval = shape.depth !== 1;
  const guess = [
    winding.type === "spiral" ? winding.turns : shape.sweep / 360,
    ...outline.map((p) => p.radius),
    // Not the first height, as moving the whole shape covers that
    ...outline.slice(1).map((p) => p.height),
    // It only matters where an oval starts. Turning a circle covers the rest.
    ...(oval ? [shape.depth, shape.start / 360] : []),
  ];
  const build = (inputs: number[]): Round => {
    const radii = inputs.slice(1, 1 + outline.length);
    const heights = [0, ...inputs.slice(1 + outline.length, 2 * outline.length)];
    const [depth, start] = inputs.slice(2 * outline.length);
    const next: Round = {
      ...shape,
      outline: radii.map((r, i) => ({ radius: Math.max(0, r), height: heights[i] })),
      ...(oval ? { depth: MathUtils.clamp(depth, 0.1, 10), start: start * 360 } : {}),
    };
    return winding.type === "spiral"
      ? { ...next, winding: { ...winding, turns: Math.max(0.1, inputs[0]) } }
      : // Never quite a full circle, as that suddenly changes the gaps
        { ...next, sweep: MathUtils.clamp(inputs[0] * 360, 1, 359.9) };
  };
  const { inputs, error } = minimise((i) => differences(build(i), target), guess, steps);
  return { shape: build(inputs), error };
}

function refineBest(shapes: Round[], target: Target, steps: number): Fit | undefined {
  return shapes.map((s) => refine(s, target, steps)).sort((a, b) => a.error - b.error)[0];
}

/** Try more outline points, as long as they make a real difference */
function improveOutline(fit: Fit, target: Target, enough: number): Fit {
  let best = fit;
  let { shape } = fit;
  const most = Math.min(MAX_OUTLINE, Math.floor(target.nodes.length / LIGHTS_PER_POINT));
  while (best.error > enough && shape.outline.length < most) {
    const outline = addOutlinePoint(shape);
    const next = refine({ ...shape, smooth: true, outline }, target, 30);
    if (next.error < best.error * WORTHWHILE) best = next;
    shape = next.shape;
  }
  return best;
}

/** Work out a spiral from how far it turns between lights */
function guessSpiral(nodes: number[][]): Round[] {
  const points = nodes.map(([x, y, z]) => new Vector3(x, y, z));
  const wires = points.slice(1).map((p, i) => p.clone().sub(points[i]));
  // Each bend is around the axis, give or take a tilt that evens out over a turn
  const axis = new Vector3();
  wires.slice(1).forEach((w, i) => axis.add(wires[i].clone().cross(w)));
  if (axis.lengthSq() < 1e-12) return [];
  axis.normalize();

  const flat = wires.map((w) => w.clone().projectOnPlane(axis));
  const angles = flat
    .slice(1)
    .map((w, i) => Math.atan2(flat[i].clone().cross(w).dot(axis), flat[i].dot(w)));
  const angle = Math.abs(median(angles));
  const turns = Math.max(0.1, (angle * wires.length) / (2 * Math.PI));

  const radii = flat.map((w) => w.length() / (2 * Math.max(0.1, Math.sin(angle / 2))));
  const third = Math.ceil(radii.length / 3);
  const rise = points[points.length - 1].clone().sub(points[0]).dot(axis);
  const outline = [
    { height: 0, radius: average(radii.slice(0, third)) },
    { height: Math.abs(rise), radius: average(radii.slice(-third)) },
  ];
  // It turns anticlockwise around the axis, so it's clockwise if it runs down it
  const winding = { type: "spiral" as const, turns, lights: nodes.length };
  return [{ ...ROUND_PRESETS[0].shape, outline, winding, clockwise: rise < 0 }];
}

/** The most likely arrangements of more than one strand, at about the right size */
function guessStrands(target: Target, counts: number[]): Round[] {
  const size = (points: number[][]) => {
    const middle = [0, 1, 2].map((axis) => average(points.map((n) => n[axis])));
    return Math.sqrt(
      average(points.map((n) => n.reduce((a, v, axis) => a + (v - middle[axis]) ** 2, 0))),
    );
  };

  const guesses: Round[] = [];
  for (const { shape: preset } of ROUND_PRESETS) {
    for (const type of ["strands", "rings"] as const) {
      for (const sweep of [90, 180, 270, 345]) {
        for (const clockwise of [false, true]) {
          for (const alternate of [false, true]) {
            const winding = { type, counts };
            const shape = { ...preset, winding, sweep, clockwise, alternate };
            guesses.push(scaleShape(shape, size(target.nodes) / size(generate(shape).nodes)));
          }
        }
      }
    }
  }
  return guesses
    .map((shape) => ({ shape, error: errorOf(shape, target) }))
    .sort((a, b) => a.error - b.error)
    .slice(0, 4)
    .map((g) => g.shape);
}

function goesRound({ winding, sweep }: Round): boolean {
  return winding.type === "spiral" ? winding.turns >= MIN_TURNS : sweep >= MIN_SWEEP;
}

/** Recognise when the gap at the end is the same as all the others */
function closeCircle(shape: Round): Round {
  const { winding } = shape;
  if (winding.type === "spiral") return shape;
  const gaps = winding.type === "strands" ? winding.counts.length : winding.counts[0];
  const full = (360 * (gaps - 1)) / gaps;
  if (Math.abs(shape.sweep - full) > FULL_CIRCLE) return shape;
  // Going clockwise around part of a circle starts at its far end
  const start = shape.clockwise ? shape.start + shape.sweep : shape.start;
  return { ...shape, start, sweep: 360 };
}

/** The same shape, described the other way up */
function turnOver(shape: Round): Round {
  const top = shape.outline[shape.outline.length - 1].height;
  const outline = shape.outline.map((p) => ({ ...p, height: top - p.height })).reverse();
  const partial = shape.winding.type !== "spiral" && shape.sweep < 360;
  const start = 180 - shape.start - (partial ? shape.sweep : 0);
  return { ...shape, outline, start, fromTop: !shape.fromTop, clockwise: !shape.clockwise };
}

/** Turn an oval by however many quarters brings it closest to an angle */
function turnOval(shape: Round, angle: number): Round {
  const quarters = Math.round(angle / 90);
  const turned = { ...shape, start: shape.start + quarters * 90 };
  if (quarters % 2 === 0) return turned;
  // The width and depth swap over
  const outline = shape.outline.map((p) => ({ ...p, radius: p.radius * shape.depth }));
  return { ...turned, outline, depth: 1 / shape.depth };
}

/** Round the settings to something sensible to show */
function tidyUp(shape: Round): Round {
  const { winding } = shape;
  return {
    ...shape,
    start: round(MathUtils.euclideanModulo(shape.start, 360), 2),
    sweep: round(shape.sweep, 2),
    depth: round(shape.depth, 3),
    outline: shape.outline.map((p) => ({
      height: round(p.height, 4),
      radius: round(p.radius, 4),
    })),
    winding:
      winding.type === "spiral" ? { ...winding, turns: round(winding.turns, 3) } : winding,
  };
}

/**
 * The ways to compare a spiral. xLights changes the spacing of the last turn so
 * that it finishes exactly at the end, which real lights don't do. Leaving that
 * turn out helps with a pipe, but not with a tree, as it's the whole tip.
 */
function spiralTargets(nodes: number[][], { winding }: Round): Target[] {
  const turns = winding.type === "spiral" ? winding.turns : 0;
  const lastTurn = turns >= MANY_TURNS ? Math.ceil(nodes.length / turns) : 1;
  return [1, lastTurn].flatMap((left) =>
    [byDistance, byAngle].map((lights) => ({ nodes: nodes.slice(0, -left), lights })),
  );
}

/** How far out a typical light is, including any that weren't compared */
function typicalError(shape: Round, target: Target, nodes: number[][]): number {
  const matrix = lineUp(shape, target);
  return median(
    target.lights(shape).map(([x, y, z], i) => {
      const [a, b, c] = nodes[i];
      return new Vector3(x, y, z).applyMatrix4(matrix).distanceTo(new Vector3(a, b, c));
    }),
  );
}

function fit(guesses: Round[], target: Target): Fit | undefined {
  const enough = target.nodes.length * CLOSE_ENOUGH ** 2;
  const first = refineBest(guesses, target, 15);
  if (!first) return undefined;
  const circle = improveOutline(refine(first.shape, target, 40), target, enough);
  if (circle.error <= enough) return circle;

  const ovals = [0, 45, 90, 135].map((turn) => ({
    ...circle.shape,
    depth: 0.9,
    start: circle.shape.start + turn,
  }));
  const oval = refineBest(ovals, target, 25);
  return oval && oval.error < circle.error * WORTHWHILE
    ? improveOutline(oval, target, enough)
    : circle;
}

/**
 * Find the round shape that's closest to a model's lights, and where to put it.
 * Each light is compared with the one in the same place in the data order, so
 * that's kept as well. Returns `undefined` if it isn't round.
 */
export function fitRound(model: Model): { shape: Round; placement: Placement } | undefined {
  if (model.nodes.length < 5) return undefined;

  // Work at a size of about 1, so the same steps suit everything
  const spans = [0, 1, 2].map((axis) => {
    const values = model.nodes.map((n) => n[axis]);
    return Math.max(...values) - Math.min(...values);
  });
  const scale = Math.max(...spans);
  if (!(scale > 0)) return undefined;
  const scaled = model.nodes.map((n) => n.map((v) => v / scale));

  const spirals = model.strands.length === 1 ? guessSpiral(scaled).filter(goesRound) : [];
  const targets =
    model.strands.length === 1
      ? spirals.flatMap((guess) => spiralTargets(scaled, guess))
      : [{ nodes: scaled, lights: byDistance }];
  const best = targets
    .flatMap((target) => {
      const guesses = spirals.length > 0 ? spirals : guessStrands(target, model.strands);
      const result = fit(guesses, target);
      if (!result) return [];
      return [{ ...result, target, typical: typicalError(result.shape, target, scaled) }];
    })
    .sort((a, b) => a.typical - b.typical)
    .at(0);
  if (!best || best.typical > RECOGNISABLE || !goesRound(best.shape)) {
    return undefined;
  }

  const target = {
    ...best.target,
    nodes: model.nodes.slice(0, best.target.nodes.length),
  };
  let shape = scaleShape(closeCircle(best.shape), scale);
  let matrix = lineUp(shape, target);
  if (new Vector3(0, 1, 0).transformDirection(matrix).y < 0) {
    shape = turnOver(shape);
    matrix = lineUp(shape, target);
  }

  // Turning around its own axis is the same as starting at a different angle.
  // Using that leaves the model itself facing forwards.
  const rotation = new Quaternion().setFromRotationMatrix(matrix);
  const twist = MathUtils.radToDeg(2 * Math.atan2(rotation.y, rotation.w));
  const spin = MathUtils.euclideanModulo(twist + 180, 360) - 180;
  shape = tidyUp(
    shape.depth === 1 ? { ...shape, start: shape.start + spin } : turnOval(shape, spin),
  );

  const placed = new Matrix4()
    .compose(
      new Vector3(...model.placement.position),
      new Quaternion().setFromEuler(new Euler(...model.placement.rotation, "XYZ")),
      new Vector3(1, 1, 1),
    )
    .multiply(lineUp(shape, target));
  const { x, y, z } = new Euler().setFromRotationMatrix(placed, "XYZ");
  return {
    shape,
    placement: {
      position: new Vector3().setFromMatrixPosition(placed).toArray(),
      rotation: [x, y, z],
    },
  };
}
