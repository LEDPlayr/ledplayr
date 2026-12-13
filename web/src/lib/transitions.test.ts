import type { Layout } from "#lib/client/index.js";
import type { Clip, SequenceProject } from "#lib/sequenceProject.js";
import type { Transition } from "#lib/transitions.js";

import { expect, test, vi } from "vitest";

import { emptyAudioEnvelope } from "#lib/audioEnvelope.js";
import { indexLayout } from "#lib/layout.js";
import { composite } from "#lib/sequenceCompositor.js";
import { changeFrameRate } from "#lib/sequenceProject.js";
import {
  newTransition,
  rescaleTransitions,
  revealed,
  revealOrder,
  transitionAlphas,
} from "#lib/transitions.js";

vi.mock("#lib/client/index.js", () => ({}));
vi.mock("#lib/stores.js", () => ({}));

const wipe = (direction: Transition["direction"], softness = 0): Transition => ({
  kind: "wipe",
  frames: 10,
  direction,
  softness,
});

test("a fade shows every light the same amount", () => {
  const fade = newTransition("fade", 10);
  expect(revealed(fade, 0, 0.25)).toBe(0.25);
  expect(revealed(fade, 1, 0.25)).toBe(0.25);
});

test("a hard edge passes each light in its order, from all off to all on", () => {
  const t = wipe("up");
  expect(revealed(t, 0, 0)).toBe(0);
  expect(revealed(t, 0.3, 0.29)).toBe(0);
  expect(revealed(t, 0.3, 0.31)).toBe(1);
  expect(revealed(t, 1, 1)).toBe(1);
});

test("a soft edge brings each light up gradually, finishing on the last frame", () => {
  const t = wipe("up", 0.5);
  const at = (order: number) => [0, 0.2, 0.4, 0.6, 0.8, 1].map((p) => revealed(t, order, p));
  for (const order of [0, 0.5, 1]) {
    const values = at(order);
    expect(values[0]).toBe(0);
    expect(values.at(-1)).toBe(1);
    values.slice(1).forEach((v, i) => expect(v).toBeGreaterThanOrEqual(values[i]));
  }
  // Partly on part way through, for a light in the middle
  expect(revealed(t, 0.5, 0.5)).toBeGreaterThan(0);
  expect(revealed(t, 0.5, 0.5)).toBeLessThan(1);
});

test("each kind orders the lights its own way", () => {
  const uv = [
    { u: 0, v: 0 },
    { u: 0.5, v: 0.5 },
    { u: 1, v: 1 },
  ];
  const nodes = [0, 1, 2];
  expect(revealOrder(wipe("up"), uv, nodes, 1)).toEqual([0, 0.5, 1]);
  expect(revealOrder(wipe("down"), uv, nodes, 1)).toEqual([1, 0.5, 0]);
  expect(revealOrder(wipe("left"), uv, nodes, 1)).toEqual([1, 0.5, 0]);
  expect(revealOrder(newTransition("middle", 10), uv, nodes, 1)).toEqual([1, 0, 1]);
  const inward = { ...newTransition("middle", 10), direction: "in" as const };
  expect(revealOrder(inward, uv, nodes, 1)).toEqual([0, 1, 0]);

  const dissolve = newTransition("dissolve", 10);
  const order = revealOrder(dissolve, uv, nodes, 7);
  expect(revealOrder(dissolve, uv, nodes, 7)).toEqual(order);
  expect(new Set(order).size).toBe(3);
  expect(order.every((r) => r >= 0 && r < 1)).toBe(true);
  // Another clip dissolves in another order
  expect(revealOrder(dissolve, uv, nodes, 8)).not.toEqual(order);
});

const clip = (into?: Transition, out?: Transition): Clip => ({
  id: "c",
  start_frame: 100,
  length_frames: 50,
  speed: 1,
  effect: {
    kind: "effect",
    effect: "solid",
    dimension: "any",
    params: { color: { r: 255, g: 0, b: 0 } },
    projection_scene: null,
  },
  transition_in: into,
  transition_out: out,
});

test("transitions only touch the clip's first and last frames", () => {
  const c = clip(newTransition("fade", 10), newTransition("fade", 5));
  const at = (frame: number) => transitionAlphas(c, frame, [0], () => [], 1)?.[0];
  // In: a bit more each frame, all of it on the last
  expect(at(100)).toBeCloseTo(0.1);
  expect(at(104)).toBeCloseTo(0.5);
  expect(at(109)).toBe(1);
  expect(at(110)).toBeUndefined();
  expect(at(144)).toBeUndefined();
  // Out: all of it on the first, and less each frame
  expect(at(145)).toBe(1);
  expect(at(149)).toBeCloseTo(0.2);
});

test("where the lights are is only worked out when it's needed", () => {
  const positions = vi.fn(() => [{ u: 0, v: 0 }]);
  transitionAlphas(clip(newTransition("dissolve", 10)), 100, [0], positions, 1);
  transitionAlphas(clip(wipe("up")), 120, [0], positions, 1);
  expect(positions).not.toHaveBeenCalled();
  transitionAlphas(clip(wipe("up")), 100, [0], positions, 1);
  expect(positions).toHaveBeenCalledTimes(1);
});

test("going out, a wipe upwards leaves from the bottom", () => {
  const c = clip(undefined, wipe("up"));
  const uv = [
    { u: 0, v: 0 },
    { u: 0, v: 1 },
  ];
  expect(transitionAlphas(c, 145, [0, 1], () => uv, 1)).toEqual([0, 1]);
});

// Two models, one above the other
const layout: Layout = {
  version: 1,
  revision: 1,
  controllers: [],
  groups: [],
  models: ["low", "high"].map((id, m) => ({
    id,
    name: id,
    channels_per_node: 3,
    nodes: Array.from({ length: 4 }, (_, i) => [i * 0.1, m * 2 + i * 0.3, 0]),
    strands: [4],
    placement: { position: [0, 0, 0], rotation: [0, 0, 0] },
    submodels: [],
  })),
};
const index = indexLayout(layout);

function project(transition: Transition): SequenceProject {
  return {
    version: 3,
    name: "Wipe",
    step_time_ms: 25,
    duration_frames: 200,
    audio_clips: [],
    lyrics: [],
    layers: [
      {
        id: "l",
        target: { type: "all" },
        blend_mode: "normal",
        opacity: 100,
        clips: [{ ...clip(transition), start_frame: 0 }],
      },
    ],
  };
}

test("a wipe goes across all of a layer's lights together, not each model's", () => {
  const p = project(wipe("up"));
  const red = (frame: number) =>
    composite(p, index, {}, {}, frame, emptyAudioEnvelope(200)).map((c) => (c.r > 128 ? 1 : 0));
  // A tenth of the way on the first frame, so the lowest light is on
  expect(red(0)).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
  // Half way, the lower model is lit and the upper one isn't yet
  expect(red(4)).toEqual([1, 1, 1, 1, 0, 0, 0, 0]);
  expect(red(9)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
});

test("transitions keep their time at another frame rate, or pasted into one", () => {
  const p = project(wipe("up"));
  const faster = changeFrameRate(p, 12.5);
  expect(faster.layers[0].clips[0].transition_in?.frames).toBe(20);
  expect(rescaleTransitions(clip(wipe("up")), 0.5).transition_in?.frames).toBe(5);
  expect(rescaleTransitions(clip(), 2)).not.toHaveProperty("transition_in", expect.anything());
});
