/**
 * A clip's transitions in and out: masks over its first and last frames that let the
 * layers below show through. See docs/internals/SequenceEditor.md.
 */
import type { UV } from "#lib/projection.js";
import type { Clip } from "#lib/sequenceProject.js";

import { hashSeed } from "#lib/rng.js";

export type TransitionKind = "fade" | "wipe" | "middle" | "dissolve";
export type TransitionDirection = "up" | "down" | "left" | "right" | "out" | "in";

export interface Transition {
  kind: TransitionKind;
  /** How long it takes */
  frames: number;
  /** For a wipe, or from the middle */
  direction?: TransitionDirection;
  /** How wide the edge between lights that are on and off is, from 0 to 1 */
  softness?: number;
}

/** The clip with its transitions `scale` times as long, as at another frame rate */
export function rescaleTransitions<T extends Clip>(clip: T, scale: number): T {
  const rescaled = (t: Transition) => ({
    ...t,
    frames: Math.max(1, Math.round(t.frames * scale)),
  });
  const copy = { ...clip };
  if (clip.transition_in) copy.transition_in = rescaled(clip.transition_in);
  if (clip.transition_out) copy.transition_out = rescaled(clip.transition_out);
  return copy;
}

/** What can be chosen, in the order it's offered */
export const TRANSITIONS: {
  kind: TransitionKind;
  label: string;
  directions?: { value: TransitionDirection; label: string }[];
  /** It has an edge that can be soft */
  edge: boolean;
}[] = [
  { kind: "fade", label: "Fade", edge: false },
  {
    kind: "wipe",
    label: "Wipe",
    edge: true,
    directions: [
      { value: "up", label: "Upwards" },
      { value: "down", label: "Downwards" },
      { value: "right", label: "To the right" },
      { value: "left", label: "To the left" },
    ],
  },
  {
    kind: "middle",
    label: "Middle",
    edge: true,
    directions: [
      { value: "out", label: "Out from the middle" },
      { value: "in", label: "In to the middle" },
    ],
  },
  { kind: "dissolve", label: "Dissolve", edge: true },
];

/** A new transition of a kind, with what it starts with */
export function newTransition(kind: TransitionKind, frames: number): Transition {
  const option = TRANSITIONS.find((t) => t.kind === kind);
  return {
    kind,
    frames,
    direction: option?.directions?.[0].value,
    softness: kind === "dissolve" ? 0 : option?.edge ? 0.1 : undefined,
  };
}

/**
 * When each light comes in the transition, from 0 for the first to 1 for the last. `uv`
 * is where each is, seen straight on, with `v` upwards. `nodes` are their numbers in the
 * show, so a dissolve picks the same order for a light whatever else is in the layer.
 */
export function revealOrder(
  transition: Transition,
  uv: UV[],
  nodes: number[],
  seed: number,
): number[] {
  switch (transition.kind) {
    case "fade":
      return uv.map(() => 0);
    case "wipe":
      switch (transition.direction) {
        case "down":
          return uv.map(({ v }) => 1 - v);
        case "right":
          return uv.map(({ u }) => u);
        case "left":
          return uv.map(({ u }) => 1 - u);
        default:
          return uv.map(({ v }) => v);
      }
    case "middle": {
      const distance = uv.map(({ u, v }) => Math.hypot(u - 0.5, v - 0.5));
      const furthest = Math.max(...distance) || 1;
      return distance.map((d) =>
        transition.direction === "in" ? 1 - d / furthest : d / furthest,
      );
    }
    case "dissolve":
      return nodes.map((node) => hashSeed(seed, node) / 4294967296);
  }
}

/** How much of a light shows, from 0 to 1, when it's `order` in a transition that's
 * `progress` of the way through */
export function revealed(transition: Transition, order: number, progress: number): number {
  if (progress <= 0) return 0;
  if (progress >= 1) return 1;
  if (transition.kind === "fade") return progress;
  const soft = Math.max(0, Math.min(1, transition.softness ?? 0));
  // The edge starts before the first light, so it's all off, and ends after the last
  const front = progress * (1 + soft);
  if (soft === 0) return front >= order ? 1 : 0;
  return Math.max(0, Math.min(1, (front - order) / soft));
}

/** How far through the clip's transition in and out it is at `frame`, from 0 to 1 */
function progressAt(clip: Clip, frame: number) {
  const since = frame - clip.start_frame;
  const left = clip.start_frame + clip.length_frames - frame;
  const into = clip.transition_in;
  const out = clip.transition_out;
  return {
    // Its last frame shows the clip fully, and the first frame out still does
    in: into && into.frames > 0 && since < into.frames ? (since + 1) / into.frames : undefined,
    out:
      out && out.frames > 0 && left <= out.frames
        ? (out.frames - left) / out.frames
        : undefined,
  };
}

/**
 * How much of each light the clip shows at `frame`, from 0 to 1, or `undefined` if it
 * isn't in a transition then. `positions` gives where the lights are, and is only asked
 * for when they're needed.
 */
export function transitionAlphas(
  clip: Clip,
  frame: number,
  nodes: number[],
  positions: () => UV[],
  seed: number,
): number[] | undefined {
  const progress = progressAt(clip, frame);
  if (progress.in === undefined && progress.out === undefined) return undefined;

  let uv: UV[] | undefined;
  const where = () => (uv ??= positions());
  const alphas = nodes.map(() => 1);
  const apply = (transition: Transition, at: number, showing: (r: number) => number) => {
    const order =
      transition.kind === "fade" || transition.kind === "dissolve"
        ? revealOrder(
            transition,
            nodes.map(() => ({ u: 0, v: 0 })),
            nodes,
            seed,
          )
        : revealOrder(transition, where(), nodes, seed);
    order.forEach((r, i) => {
      alphas[i] = Math.min(alphas[i], showing(revealed(transition, r, at)));
    });
  };
  if (clip.transition_in && progress.in !== undefined) {
    apply(clip.transition_in, progress.in, (r) => r);
  }
  // Going out, they go in the same order, so a wipe upwards leaves from the bottom
  if (clip.transition_out && progress.out !== undefined) {
    apply(clip.transition_out, progress.out, (r) => 1 - r);
  }
  return alphas;
}
