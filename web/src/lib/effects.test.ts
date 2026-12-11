import type { Color, Layout } from "#lib/client/index.js";
import type { Dimension } from "#lib/effects.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { expect, test, vi } from "vitest";

import { emptyAudioEnvelope } from "#lib/audioEnvelope.js";
import { carryOver, EFFECTS, findEffect, searchEffects } from "#lib/effects.js";
import { rain } from "#lib/effects2d.js";
import { shockwave3d } from "#lib/effects3d.js";
import { indexLayout } from "#lib/layout.js";
import { projectNodes } from "#lib/projection.js";
import { composite } from "#lib/sequenceCompositor.js";
import { convertEffect, effectName, normalizeProject } from "#lib/sequenceProject.js";

vi.mock("#lib/client/index.js", () => ({}));
vi.mock("#lib/stores.js", () => ({}));

const RED = { r: 255, g: 0, b: 0 };
const BLACK = { r: 0, g: 0, b: 0 };

const layout: Layout = {
  version: 1,
  revision: 1,
  controllers: [],
  groups: [],
  models: [
    {
      id: "m",
      name: "m",
      channels_per_node: 3,
      nodes: Array.from({ length: 6 }, (_, i) => [i * 0.4, (i % 3) * 0.3, i * 0.1]),
      strands: [6],
      placement: { position: [0, 0, 0], rotation: [0, 0, 0] },
      submodels: [],
    },
  ],
};
const index = indexLayout(layout);

/** A project saved before version 2, with one clip */
function oldProject(effect: unknown, speed = 1): unknown {
  return {
    version: 1,
    name: "p",
    step_time_ms: 25,
    duration_frames: 40,
    audio_clips: [],
    layers: [
      {
        id: "l",
        target: { type: "all" },
        blend_mode: "normal",
        opacity: 100,
        clips: [{ id: "c", start_frame: 2, length_frames: 30, speed, effect }],
      },
    ],
  };
}

const draw = (project: unknown, frame: number, patterns: Record<string, Color[]> = {}) =>
  composite(
    normalizeProject(structuredClone(project)),
    index,
    {},
    patterns,
    frame,
    emptyAudioEnvelope(40),
  );

test("old clips are converted", () => {
  const cases: [unknown, string, Dimension, Record<string, unknown>][] = [
    [{ solid: RED }, "solid", "any", { color: RED }],
    [{ chase: { color: RED, width: 2 } }, "chase", "1d", { color: RED, width: 2 }],
    [{ pattern: "spectral" }, "pattern", "1d", { pattern: "spectral", moving: false }],
    [{ moving_pattern: "rainbow" }, "pattern", "1d", { pattern: "rainbow", moving: true }],
    [
      { custom_moving_pattern: [RED] },
      "pattern",
      "1d",
      { pattern: "spectral", moving: true, custom: [RED] },
    ],
    [
      { kind: "effect2d", effect: "vu_bars", projection_scene: "Front", params: { a: 1 } },
      "level_meter",
      "2d",
      { a: 1 },
    ],
    [{ kind: "effect3d", effect: "rain3d", params: { a: 1 } }, "rain", "3d", { a: 1 }],
    [{ kind: "effect3d", effect: "orbit3d", params: {} }, "orbit", "3d", {}],
    [{ kind: "effect3d", effect: "shockwave3d", params: {} }, "shockwave", "3d", {}],
    [
      { kind: "effect3d", effect: "volumetric_noise", params: {} },
      "volumetric_noise",
      "3d",
      {},
    ],
  ];
  for (const [old, effect, dimension, params] of cases) {
    const converted = convertEffect(old);
    expect(converted).toMatchObject({ kind: "effect", effect, dimension, params });
    expect(findEffect(effect)?.variants[dimension]).toBeDefined();
    // Converting again changes nothing
    expect(convertEffect(converted)).toEqual(converted);
  }
  expect(convertEffect({ kind: "effect2d", effect: "fire", params: {} })).toMatchObject({
    projection_scene: null,
  });
  const imported = { kind: "imported", sequence: "a.fseq", offset_ms: 5 };
  expect(convertEffect(imported)).toEqual(imported);
});

test("every 2D effect has a new name", () => {
  for (const old of [
    "rain",
    "puddles",
    "fire",
    "explosion",
    "plasma",
    "ripples",
    "twinkle",
    "spiral",
    "bars",
    "meteors",
    "vu_bars",
    "beat_strobe",
    "spectrum_wash",
    "fireworks",
    "lightning",
  ]) {
    const converted = convertEffect({ kind: "effect2d", effect: old, params: {} });
    if (converted.kind !== "effect") throw new Error("not an effect");
    expect(findEffect(converted.effect)?.variants["2d"], old).toBeDefined();
  }
});

test("loading a project saves it in the new format", () => {
  const project = normalizeProject(oldProject({ solid: RED }));
  expect(project.version).toBe(2);
  expect(JSON.stringify(project)).not.toContain('"solid":{');
});

test("converted 1D clips draw as they did", () => {
  const frame = 5;
  // Lit lights move one along each frame after the clip starts
  expect(
    draw(oldProject({ chase: { color: RED, width: 1.5 } }), frame).map((c) => c.r),
  ).toEqual([0, 0, 0, 255, 255, 0]);
  expect(draw(oldProject({ solid: RED }), frame)).toEqual(Array(6).fill(RED));

  const gradient = Array.from({ length: 6 }, (_, i) => ({ r: i, g: 0, b: 0 }));
  const patterns = { "rainbow@6": gradient };
  expect(draw(oldProject({ pattern: "rainbow" }), frame, patterns)).toEqual(gradient);
  expect(
    // Four steps in, at twice the speed
    draw(oldProject({ moving_pattern: "rainbow" }, 2), 4, patterns).map((c) => c.r),
  ).toEqual([2, 3, 4, 5, 0, 1]);
});

test("converted 2D and 3D clips draw as they did", () => {
  const frame = 9;
  const t = ((frame - 2) * 25) / 1000;
  const nodes = index.nodes;

  const rainParams = { color: RED, background: BLACK, density: 0.5, speed: 2 };
  const uvs = projectNodes(null, nodes);
  expect(
    draw(
      oldProject({
        kind: "effect2d",
        effect: "rain",
        projection_scene: null,
        params: rainParams,
      }),
      frame,
    ),
  ).toEqual(uvs.map(({ u, v }) => rain(u, v, t, rainParams)));

  const shock = {
    origin: { x: 0.5, y: 0, z: 0 },
    color: RED,
    background: BLACK,
    speed: 3,
    width: 0.4,
  };
  expect(
    draw(oldProject({ kind: "effect3d", effect: "shockwave3d", params: shock }), frame),
  ).toEqual(nodes.map((n) => shockwave3d(n.x, n.y, n.z, t, shock)));
});

test("every effect draws a colour for every light, with its defaults", () => {
  for (const effect of EFFECTS) {
    for (const [dimension, variant] of Object.entries(effect.variants)) {
      const project: SequenceProject = normalizeProject(
        oldProject({
          kind: "effect",
          effect: effect.id,
          dimension,
          params: variant.defaults(),
          projection_scene: null,
        }),
      );
      const colors = composite(project, index, {}, {}, 10, emptyAudioEnvelope(40));
      expect(colors, `${effect.id} ${dimension}`).toHaveLength(6);
      for (const c of colors) {
        expect([c.r, c.g, c.b].every(Number.isFinite), `${effect.id} ${dimension}`).toBe(true);
      }
    }
  }
});

test("effects from a newer LEDPlayr are left dark", () => {
  const unknown = {
    kind: "effect",
    effect: "nope",
    dimension: "2d",
    params: {},
    projection_scene: null,
  };
  expect(draw(oldProject(unknown), 5)).toEqual(Array(6).fill(BLACK));
  expect(effectName(convertEffect(unknown))).toBe("nope");
});

test("every effect can be found by part of its name", () => {
  for (const effect of EFFECTS) {
    const part = effect.name.slice(1, 4);
    const found = searchEffects(part.toUpperCase()).flatMap((g) => g.effects);
    expect(found, part).toContain(effect);
  }
  expect(searchEffects("twi").flatMap((g) => g.effects.map((e) => e.name))).toEqual([
    "Twinkle",
  ]);
  expect(searchEffects("zzz")).toEqual([]);
  // Groups are in a fixed order
  expect(searchEffects("").map((g) => g.group)).toEqual([
    "Basic",
    "Movement",
    "Nature",
    "Music",
    "Celebration",
  ]);
});

test("each effect is listed once", () => {
  const ids = EFFECTS.map((e) => e.id);
  expect(new Set(ids).size).toBe(ids.length);
  const names = EFFECTS.map((e) => e.name);
  expect(new Set(names).size).toBe(names.length);
});

test("changing dimension keeps the colours and speed", () => {
  const rain = findEffect("rain");
  const two = { ...rain!.variants["2d"]!.defaults(), color: { r: 1, g: 2, b: 3 }, speed: 7 };
  const three = carryOver(two, rain!.variants["3d"]!.defaults());
  expect(three).toMatchObject({ color: { r: 1, g: 2, b: 3 }, speed: 7, axis: "z", scale: 3 });
  // It's a copy
  (three.color as Color).r = 9;
  expect(two.color.r).toBe(1);
});

test("names say which dimension, when there's a choice", () => {
  const name = (effect: unknown) => effectName(convertEffect(effect));
  expect(name({ kind: "effect3d", effect: "rain3d", params: {} })).toBe("Rain (3D)");
  expect(name({ kind: "effect2d", effect: "fire", params: {} })).toBe("Fire");
  expect(name({ moving_pattern: "rainbow" })).toBe("Moving pattern: rainbow");
});
