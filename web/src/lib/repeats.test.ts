import type { Dimension } from "#lib/effects.js";
import type { DisplayNode } from "#lib/layout.js";

import { describe, expect, it, vi } from "vitest";

import { emptyAudioEnvelope } from "#lib/audioEnvelope.js";
import { dimensionsOf, EFFECTS } from "#lib/effects.js";
import { describeRepeats, repeatsOf } from "#lib/repeats.js";

vi.mock("#lib/client/index.js", () => ({}));
vi.mock("#lib/stores.js", () => ({}));

// Lights on a little 3D grid, so every dimension has something to draw
const nodes: DisplayNode[] = [];
for (let i = 0; i < 24; i++)
  nodes.push({
    node: i,
    x: (i % 4) * 0.3,
    y: Math.floor(i / 4) * 0.2,
    z: (i % 3) * 0.1,
  } as DisplayNode);

const context = (step: number) => ({
  t: (step * 25) / 1000,
  step,
  frame: step,
  stepTimeMs: 25,
  scene: null,
  straightOn: false,
  audio: emptyAudioEnvelope(1),
  patterns: {},
  seed: 7,
  progress: 0.5,
  sinceStart: step,
  lyrics: [],
});

const rounded = (lights: { r: number; g: number; b: number }[]) =>
  lights.map((l) => [l.r, l.g, l.b].map((c) => Math.round(c)));

describe("repeatsOf", () => {
  it("knows every effect, apart from a picture that isn't loaded", () => {
    for (const effect of EFFECTS)
      for (const dimension of dimensionsOf(effect)) {
        const params = effect.variants[dimension]?.defaults() as Record<string, unknown>;
        if (effect.id === "picture") continue;
        expect(
          repeatsOf(effect.id, dimension, params),
          `${effect.id} ${dimension}`,
        ).toBeDefined();
      }
  });

  it("is right: each effect looks the same a cycle later", () => {
    let checked = 0;
    for (const effect of EFFECTS)
      for (const dimension of dimensionsOf(effect) as Dimension[]) {
        const variant = effect.variants[dimension];
        if (!variant) continue;
        const params = variant.defaults() as Record<string, unknown>;
        const repeats = repeatsOf(effect.id, dimension, params);
        const loop = describeRepeats(repeats, 1, 25, [nodes.length]);
        if (!loop?.frames) continue;
        for (const start of [3, 41]) {
          const now = variant.draw(params, nodes, context(start));
          const later = variant.draw(params, nodes, context(start + loop.frames));
          expect(rounded(later), `${effect.id} ${dimension}`).toEqual(rounded(now));
        }
        // And it's not the same at any time, so the check means something
        if (repeats?.kind !== "still")
          expect(
            rounded(variant.draw(params, nodes, context(3 + Math.floor(loop.frames / 2)))),
            `${effect.id} ${dimension} changes`,
          ).not.toEqual(rounded(variant.draw(params, nodes, context(3))));
        checked++;
      }
    expect(checked).toBeGreaterThanOrEqual(10);
  });

  it("works out stripes and strobes from their settings", () => {
    const colors = [1, 2, 3].map(() => ({ color: { r: 0, g: 0, b: 0 } }));
    expect(repeatsOf("stripes", "1d", { colors, movement: 1 })).toEqual({
      kind: "every",
      seconds: 3,
    });
    expect(repeatsOf("stripes", "1d", { colors, movement: 0 })).toEqual({ kind: "still" });
    expect(repeatsOf("strobe", "any", { rate: 8 })).toEqual({ kind: "every", seconds: 0.125 });
    expect(repeatsOf("colour_wash", "2d", { period: 0 })).toEqual({ kind: "still" });
    expect(repeatsOf("pattern", "1d", { moving: false })).toEqual({ kind: "still" });
  });
});

describe("describeRepeats", () => {
  const every = (seconds: number) => ({ kind: "every" as const, seconds });

  it("says how many frames a loop is", () => {
    expect(describeRepeats(every(1), 1, 25)).toEqual({
      text: "Repeats every 40 frames (1 s).",
      frames: 40,
    });
    // Twice as fast, half as long
    expect(describeRepeats(every(1), 2, 25)?.frames).toBe(20);
    expect(describeRepeats(every(1), -1, 25)?.frames).toBe(40);
  });

  it("finds the fewest times round that's a whole number of frames", () => {
    // 2.5 frames each, so twice round is 5
    expect(describeRepeats(every(0.0625), 1, 25)).toEqual({
      text: "Repeats every 2.5 frames (0.06 s). 2 times round is exactly 5 frames.",
      frames: 5,
    });
    expect(describeRepeats(every(Math.SQRT2), 1, 25)?.frames).toBeUndefined();
  });

  it("goes round all the wires together", () => {
    expect(describeRepeats({ kind: "lights" }, 1, 25, [4, 6])?.frames).toBe(12);
    expect(describeRepeats({ kind: "lights" }, 1, 25)?.frames).toBeUndefined();
  });

  it("says when there's no loop to find", () => {
    expect(describeRepeats({ kind: "random" }, 1, 25)?.frames).toBeUndefined();
    expect(describeRepeats(every(1), 0, 25)?.text).toMatch(/any length/);
    expect(describeRepeats(undefined, 1, 25)).toBeUndefined();
  });
});
