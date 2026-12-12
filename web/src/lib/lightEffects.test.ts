import type { Layout } from "#lib/client/index.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { expect, test, vi } from "vitest";

import { emptyAudioEnvelope } from "#lib/audioEnvelope.js";
import { indexLayout } from "#lib/layout.js";
import {
  beatFlash,
  beatSparkle,
  chance,
  cyclicLookup,
  fade,
  randomColours,
  sparkle,
  strobe,
  twinkle,
} from "#lib/lightEffects.js";
import { composite } from "#lib/sequenceCompositor.js";
import { convertEffect, normalizeProject } from "#lib/sequenceProject.js";

vi.mock("#lib/client/index.js", () => ({}));
vi.mock("#lib/stores.js", () => ({}));

const RED = { r: 255, g: 0, b: 0 };
const GREEN = { r: 0, g: 255, b: 0 };
const BLUE = { r: 0, g: 0, b: 255 };
const BLACK = { r: 0, g: 0, b: 0 };
const times = Array.from({ length: 400 }, (_, i) => i * 0.025);
const lights = Array.from({ length: 50 }, (_, i) => i);

test("chance is the same each time, and different for each input", () => {
  expect(chance(1, 2, 3, 4)).toBe(chance(1, 2, 3, 4));
  const all = [chance(1, 2, 3, 4), chance(2, 2, 3, 4), chance(1, 3, 3, 4), chance(1, 2, 4, 4)];
  expect(new Set(all).size).toBe(4);
  expect(all.every((x) => x >= 0 && x < 1)).toBe(true);
});

test("fading from clear fades in over what's below", () => {
  const clear = { ...BLACK, a: 0 };
  expect(fade(clear, RED, 0.25)).toEqual({ ...RED, a: 0.25 });
  expect(fade(RED, clear, 0.25)).toEqual({ ...RED, a: 0.75 });
  expect(fade(RED, BLUE, 0.5)).toEqual({ r: 127.5, g: 0, b: 127.5 });
  expect(fade(RED, BLUE, 1)).not.toHaveProperty("a");
});

test("twinkles fade in and out, in the palette's colours, about as often as asked", () => {
  const p = {
    palette: [{ color: RED }, { color: BLUE }],
    background: null,
    density: 0.3,
    duration: 1,
  };
  let twinkling = 0;
  for (const light of lights) {
    for (const t of times) {
      const c = twinkle(7, light, t, p);
      expect(twinkle(7, light, t, p)).toEqual(c);
      if (c.a === 0) continue;
      twinkling++;
      // Only red or blue, never a mix
      expect(c.g).toBe(0);
      expect(c.r === 0 || c.b === 0).toBe(true);
    }
  }
  const share = twinkling / (lights.length * times.length);
  expect(share).toBeGreaterThan(0.2);
  expect(share).toBeLessThan(0.4);

  // A twinkle rises then falls
  const light = lights.find((l) => times.some((t) => (twinkle(7, l, t, p).a ?? 1) > 0.9))!;
  const peak = times.findIndex((t) => (twinkle(7, light, t, p).a ?? 1) > 0.9);
  const a = (i: number) => twinkle(7, light, times[i], p).a ?? 1;
  expect(a(peak - 4)).toBeLessThan(a(peak));
  expect(a(peak + 8)).toBeLessThan(a(peak + 2));
});

test("a different clip twinkles differently", () => {
  const p = { palette: [{ color: RED }], background: BLACK, density: 0.5, duration: 0.5 };
  const pattern = (seed: number) => lights.map((l) => twinkle(seed, l, 1, p).r);
  expect(pattern(1)).not.toEqual(pattern(2));
});

test("sparkles are fully on or off", () => {
  const p = { color: RED, background: GREEN, density: 0.1, rate: 10 };
  let on = 0;
  for (const light of lights)
    for (const t of times) {
      const c = sparkle(3, light, t, p);
      expect([RED, GREEN]).toContainEqual(c);
      if (c === RED) on++;
    }
  expect(on / (lights.length * times.length)).toBeCloseTo(0.1, 1);
});

test("strobe flashes everything together", () => {
  const p = { color: RED, background: null, rate: 2, duty: 0.25 };
  expect(strobe(0.1, p)).toEqual(RED);
  expect(strobe(0.2, p).a).toBe(0);
  expect(strobe(0.55, p)).toEqual(RED);
});

test("random colours come from the palette", () => {
  const palette = [{ color: RED }, { color: GREEN }, { color: BLUE }];
  const seen = new Set<string>();
  for (const light of lights) {
    const c = randomColours(5, light, 3.3, { palette, interval: 1, blend: 0 });
    expect([RED, GREEN, BLUE]).toContainEqual(c);
    seen.add(JSON.stringify(c));
  }
  expect(seen.size).toBe(3);
});

test("a colour wash goes round, back to the first colour", () => {
  const palette = [{ color: RED }, { color: BLUE }];
  expect(cyclicLookup(palette, 0)).toEqual(RED);
  expect(cyclicLookup(palette, 0.5)).toEqual(BLUE);
  expect(cyclicLookup(palette, 1)).toEqual(RED);
  expect(cyclicLookup([{ color: GREEN }], 0.3)).toEqual(GREEN);
  // As the palette editor saves them, with the last colour at the end
  const placed = [
    { color: RED, position: 0 },
    { color: GREEN, position: 0.5 },
    { color: BLUE, position: 1 },
  ];
  expect(cyclicLookup(placed, 1 / 3)).toEqual(GREEN);
  expect(cyclicLookup(placed, 2 / 3)).toEqual(BLUE);
  const between = cyclicLookup(placed, 5 / 6);
  for (const [got, want] of [
    [between.r, 127.5],
    [between.g, 0],
    [between.b, 127.5],
  ])
    expect(got).toBeCloseTo(want);
  // Halfway from the last back to the first
  const back = cyclicLookup(palette, 1.25 + 0.5);
  for (const [got, want] of [
    [back.r, 127.5],
    [back.g, 0],
    [back.b, 127.5],
  ])
    expect(got).toBeCloseTo(want);
});

// The trees in the local xLights sequence: green, with lights fading to red or blue
const layout: Layout = {
  version: 1,
  revision: 1,
  controllers: [],
  groups: [],
  models: [
    {
      id: "tree",
      name: "Tree",
      channels_per_node: 3,
      nodes: lights.map((i) => [0, i * 0.1, 0]),
      strands: [lights.length],
      placement: { position: [0, 0, 0], rotation: [0, 0, 0] },
      submodels: [],
    },
  ],
};

test("a twinkle over a solid crossfades from it", () => {
  const project: SequenceProject = {
    version: 3,
    name: "trees",
    step_time_ms: 25,
    duration_frames: 400,
    audio_clips: [],
    lyrics: [],
    layers: ["solid", "twinkle"].map((effect, i) => ({
      id: `l${i}`,
      target: { type: "all" },
      blend_mode: "normal",
      opacity: 100,
      clips: [
        {
          id: `c${i}`,
          start_frame: 0,
          length_frames: 400,
          speed: 1,
          effect: {
            kind: "effect",
            effect,
            dimension: "any",
            params:
              effect === "solid"
                ? { color: GREEN }
                : { palette: [{ color: RED }], background: null, density: 0.3, duration: 1 },
            projection_scene: null,
          },
        },
      ],
    })),
  };
  const index = indexLayout(layout);
  let mixed = 0;
  for (let frame = 0; frame < 400; frame += 5) {
    for (const c of composite(project, index, {}, {}, frame, emptyAudioEnvelope(400))) {
      // Always between green and red, never darker or yellow
      expect(c.r + c.g).toBeCloseTo(255);
      expect(c.b).toBe(0);
      if (c.r > 10 && c.g > 10) mixed++;
    }
  }
  expect(mixed).toBeGreaterThan(0);
});

test("a fade goes from one colour to the other over the clip", () => {
  const project = normalizeProject({
    version: 3,
    name: "f",
    step_time_ms: 25,
    duration_frames: 11,
    audio_clips: [],
    layers: [
      {
        id: "l",
        target: { type: "all" },
        blend_mode: "normal",
        opacity: 100,
        clips: [
          {
            id: "c",
            start_frame: 0,
            length_frames: 11,
            speed: 1,
            effect: {
              kind: "effect",
              effect: "fade",
              dimension: "any",
              params: { from: RED, to: BLUE },
              projection_scene: null,
            },
          },
        ],
      },
    ],
  });
  const at = (frame: number) =>
    composite(project, indexLayout(layout), {}, {}, frame, emptyAudioEnvelope(11))[0];
  expect(at(0)).toEqual(RED);
  expect(at(5)).toEqual({ r: 127.5, g: 0, b: 127.5 });
  expect(at(10)).toEqual(BLUE);
});

test("the old 2D Twinkle becomes the new one", () => {
  expect(
    convertEffect({
      kind: "effect2d",
      effect: "twinkle",
      projection_scene: "Front",
      params: { color: RED, background: BLACK, density: 0.2, rate: 4 },
    }),
  ).toEqual({
    kind: "effect",
    effect: "twinkle",
    dimension: "any",
    params: { palette: [{ color: RED }], background: BLACK, density: 0.2, duration: 0.25 },
    projection_scene: null,
  });
});

test("beat sparkles start dense and die away before the next beat", () => {
  const p = {
    palette: [{ color: RED }, { color: BLUE }],
    background: null,
    density: 0.5,
    decay: 1,
    rate: 20,
  };
  const share = (since: number) =>
    times.filter((t) => lights.some((light) => (beatSparkle(7, light, t, since, p).a ?? 1) > 0))
      .length / times.length;
  const on = (since: number) => {
    let count = 0;
    for (const t of times)
      for (const light of lights) if ((beatSparkle(7, light, t, since, p).a ?? 1) > 0) count++;
    return count / (times.length * lights.length);
  };
  expect(on(0)).toBeCloseTo(0.5, 1);
  expect(on(0.5)).toBeCloseTo(0.25, 1);
  expect(on(1)).toBe(0);
  expect(on(Infinity)).toBe(0);
  expect(share(0)).toBe(1);
  // Only the palette's colours
  for (const light of lights) {
    const c = beatSparkle(7, light, 0.3, 0, p);
    if ((c.a ?? 1) > 0) expect([RED, BLUE]).toContainEqual(c);
  }
});

test("a beat flash fades back to what's below", () => {
  const p = { color: RED, background: null, decay: 0.5 };
  expect(beatFlash(0, p)).toEqual(RED);
  expect(beatFlash(0.25, p)).toEqual({ ...RED, a: 0.5 });
  expect(beatFlash(Infinity, p).a).toBe(0);
});

test("music effects only see beats in their own clip", () => {
  const audio = emptyAudioEnvelope(40);
  audio.beat[8] = 1;
  audio.beat[30] = 1;
  const project = normalizeProject({
    version: 3,
    name: "b",
    step_time_ms: 25,
    duration_frames: 40,
    audio_clips: [],
    layers: [
      {
        id: "l",
        target: { type: "all" },
        blend_mode: "normal",
        opacity: 100,
        clips: [
          {
            id: "c",
            start_frame: 10,
            length_frames: 30,
            speed: 1,
            effect: {
              kind: "effect",
              effect: "beat_strobe",
              dimension: "any",
              params: { color: RED, background: BLACK, decay: 1 },
              projection_scene: null,
            },
          },
        ],
      },
    ],
  });
  const at = (frame: number) =>
    composite(project, indexLayout(layout), {}, {}, frame, audio)[0];
  // The beat at frame 8 was before the clip
  expect(at(12)).toEqual(BLACK);
  expect(at(30)).toEqual(RED);
  expect(at(31).r).toBeGreaterThan(200);
});

test("a twinkle can come on at once and fade out", () => {
  const p = { palette: [{ color: RED }], background: null, density: 1, duration: 1, rise: 0 };
  // One light, through one twinkle: bright at its start, dimmer after
  const alphas = times.map((t) => twinkle(3, 0, t, p).a ?? 1);
  const rises = alphas.filter((a, i) => i > 0 && a > alphas[i - 1] + 0.2).length;
  const falls = alphas.filter((a, i) => i > 0 && a < alphas[i - 1] - 0.2).length;
  expect(rises).toBeGreaterThan(0);
  expect(falls).toBe(0);
  // Unset is even, as before the setting
  const even = { ...p, rise: undefined };
  for (const t of times.slice(0, 80)) {
    expect(twinkle(3, 0, t, even)).toEqual(twinkle(3, 0, t, { ...p, rise: 0.5 }));
  }
});
