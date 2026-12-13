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
import {
  changeFrameRate,
  convertEffect,
  effectName,
  normalizeProject,
} from "#lib/sequenceProject.js";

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
    [{ kind: "effect3d", effect: "orbit3d", params: {} }, "spiral", "3d", {}],
    [{ kind: "effect3d", effect: "shockwave3d", params: {} }, "ripples", "3d", {}],
    [{ kind: "effect3d", effect: "volumetric_noise", params: {} }, "plasma", "3d", {}],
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
    expect(findEffect(converted.effect)?.variants[converted.dimension], old).toBeDefined();
  }
});

test("loading a project saves it in the new format", () => {
  const project = normalizeProject(oldProject({ solid: RED }));
  expect(project.version).toBe(3);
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
    "Pictures",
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
  const two = {
    ...rain!.variants["2d"]!.defaults(),
    color: { r: 1, g: 2, b: 3 },
    density: 0.7,
  };
  const three = carryOver(rain!, two, rain!.variants["3d"]!.defaults());
  expect(three).toMatchObject({
    color: { r: 1, g: 2, b: 3 },
    density: 0.7,
    axis: "z",
    scale: 3,
  });
  // It's a copy
  (three.color as Color).r = 9;
  expect(two.color.r).toBe(1);
});

test("names say which dimension, when there's a choice", () => {
  const name = (effect: unknown) => effectName(convertEffect(effect));
  expect(name({ kind: "effect3d", effect: "rain3d", params: {} })).toBe("Rain (3D)");
  expect(name({ kind: "effect2d", effect: "fire", params: {} })).toBe("Fire (2D)");
  expect(name({ kind: "effect2d", effect: "puddles", params: {} })).toBe("Puddles");
  expect(name({ moving_pattern: "rainbow" })).toBe("Moving pattern: rainbow");
});

test("clips saved before the pairs were merged are renamed", () => {
  for (const [old, now] of [
    ["shockwave", "ripples"],
    ["orbit", "spiral"],
    ["volumetric_noise", "plasma"],
  ]) {
    const params = { a: 1 };
    const effect = {
      kind: "effect",
      effect: old,
      dimension: "3d",
      params,
      projection_scene: null,
    };
    expect(convertEffect(effect)).toEqual({ ...effect, effect: now });
  }
  expect(EFFECTS.map((e) => e.id)).not.toContain("shockwave");
});

test("merged effects switch between 2D and 3D, keeping colours, palettes and speed", () => {
  for (const id of ["ripples", "spiral", "plasma"]) {
    const effect = findEffect(id)!;
    expect(Object.keys(effect.variants).sort(), id).toEqual(["2d", "3d"]);
    const two = effect.variants["2d"]!.defaults();
    const three = effect.variants["3d"]!.defaults();
    const changed: Record<string, unknown> = { ...two, speed: 5 };
    for (const [key, value] of Object.entries(changed)) {
      if (typeof value === "object" && value && "r" in value)
        changed[key] = { r: 1, g: 2, b: 3 };
      if (key === "palette") changed[key] = [{ color: { r: 4, g: 5, b: 6 } }];
    }
    const switched = carryOver(effect, changed, three);
    // Only Ripples has a speed of its own, for its rings. The others use the clip's.
    expect(switched.speed, id).toBe(id === "ripples" ? 5 : undefined);
    for (const key of Object.keys(three)) {
      if (
        key === "palette" ||
        (typeof three[key] === "object" && "r" in (three[key] as object))
      )
        expect(switched[key], `${id} ${key}`).toEqual(changed[key]);
    }
    // And back again
    expect(carryOver(effect, switched, two).speed).toBe(id === "ripples" ? 5 : undefined);
  }
});

test("positions and sizes aren't kept, since each dimension measures them differently", () => {
  const ripples = findEffect("ripples")!;
  const two = { ...ripples.variants["2d"]!.defaults(), width: 0.9 };
  const three = carryOver(ripples, two, ripples.variants["3d"]!.defaults());
  expect(three.origin).toEqual({ x: 0, y: 0, z: 0 });
  expect(three.width).toBe(0.5);
  expect(three).not.toHaveProperty("originMode");

  const spiral = findEffect("spiral")!;
  const arms = carryOver(
    spiral,
    { ...spiral.variants["2d"]!.defaults(), armCount: 9 },
    spiral.variants["3d"]!.defaults(),
  );
  expect(arms.armCount).toBe(9);
});

test("an effect's speed that only scaled time becomes the clip's", () => {
  const rainParams = { color: RED, background: BLACK, density: 0.5, speed: 2.5 };
  const project = normalizeProject(
    oldProject({
      kind: "effect2d",
      effect: "rain",
      projection_scene: null,
      params: rainParams,
    }),
  );
  const clip = project.layers[0].clips[0];
  expect(clip.speed).toBe(2.5);
  expect(clip.effect).not.toHaveProperty("params.speed");

  // Both changed: they multiply
  const both = normalizeProject(
    oldProject({ kind: "effect3d", effect: "orbit3d", params: { speed: 2 } }, 1.5),
  );
  expect(both.layers[0].clips[0].speed).toBe(3);

  // Where it means more, it stays
  const ripples = normalizeProject(
    oldProject({ kind: "effect2d", effect: "ripples", params: { speed: 4 } }, 2),
  );
  expect(ripples.layers[0].clips[0]).toMatchObject({
    speed: 2,
    effect: { params: { speed: 4 } },
  });

  // Loading again changes nothing
  expect(normalizeProject(structuredClone(project))).toEqual(project);
});

test("only effects where it means more have a speed setting", () => {
  const withSpeed = EFFECTS.flatMap((e) =>
    Object.entries(e.variants)
      .filter(([, v]) => v.settings.some((s) => s.key === "speed"))
      .map(([d]) => `${e.id} ${d}`),
  );
  expect(withSpeed.sort()).toEqual([
    "fireworks 2d",
    "fireworks 3d",
    "meteors 1d",
    "meteors 2d",
    "meteors 3d",
    "ripples 2d",
    "ripples 3d",
  ]);
  for (const e of EFFECTS) {
    for (const v of Object.values(e.variants)) {
      expect(v.settings.some((s) => s.key === "speed")).toBe("speed" in v.defaults());
      expect(v.settings.every((s) => s.kind !== "number" || s.label !== "Speed")).toBe(true);
    }
  }
});

test("3D ripples start from the middle of the lights, unless saved with an origin", () => {
  const ripples = findEffect("ripples")?.variants["3d"];
  if (!ripples) throw new Error("no 3D ripples");
  const nodes = index.nodes;
  const context = (t: number) => ({
    t,
    step: 0,
    frame: 0,
    stepTimeMs: 25,
    scene: null,
    straightOn: false,
    audio: emptyAudioEnvelope(1),
    patterns: {},
    seed: 1,
    progress: 0,
    sinceStart: 0,
    lyrics: [],
  });
  const fresh = ripples.defaults() as Record<string, unknown>;
  expect(fresh.fromMiddle).toBe(true);
  // The lights' middle is at (1, 0.3, 0.25)
  const middle = { x: 1, y: 0.3, z: 0.25 };
  const at = (origin: typeof middle) =>
    nodes.map((n) =>
      shockwave3d(n.x, n.y, n.z, 0.4, {
        origin,
        color: RED,
        background: BLACK,
        speed: fresh.speed as number,
        width: fresh.width as number,
      }),
    );
  expect(
    ripples.draw({ ...fresh, color: RED, background: BLACK }, nodes, context(0.4)),
  ).toEqual(at(middle));
  // Saved before the setting existed
  const saved: Record<string, unknown> = { ...fresh, color: RED, background: BLACK };
  delete saved.fromMiddle;
  expect(ripples.draw(saved, nodes, context(0.4))).toEqual(at({ x: 0, y: 0, z: 0 }));
});

test("a project at another frame rate looks the same at the same times", () => {
  const clip = (
    id: string,
    start: number,
    length: number,
    effect: string,
    params: object,
    speed = 1,
  ) => ({
    id,
    start_frame: start,
    length_frames: length,
    speed,
    effect: {
      kind: "effect",
      effect,
      dimension: effect === "chase" ? "1d" : "any",
      params,
      projection_scene: null,
    },
  });
  const layer = (id: string, clips: unknown[]) => ({
    id,
    target: { type: "all" },
    blend_mode: "normal",
    opacity: 100,
    clips,
  });
  const project = normalizeProject({
    version: 3,
    name: "p",
    step_time_ms: 25,
    duration_frames: 120,
    audio_clips: [
      {
        id: "a",
        file: "song.mp3",
        start_frame: 3,
        length_frames: 77,
        source_offset_seconds: 0,
      },
    ],
    layers: [
      layer("wash", [
        clip("w1", 0, 40, "colour_wash", {
          palette: [{ color: RED }, { color: BLACK }],
          period: 0.5,
        }),
        clip(
          "w2",
          40,
          39,
          "strobe",
          { color: RED, background: BLACK, rate: 4, duty: 0.5 },
          0.5,
        ),
      ]),
      layer("chase", [clip("c", 20, 60, "chase", { color: RED, width: 1 }, 2)]),
    ],
  });
  const half = changeFrameRate(project, 50);
  expect(half.step_time_ms).toBe(50);
  expect(half.duration_frames).toBe(60);
  // Clips that touched still do, though 79 frames is an odd number
  const [w1, w2] = half.layers[0].clips;
  expect([w1.start_frame, w1.length_frames, w2.start_frame, w2.length_frames]).toEqual([
    0, 20, 20, 20,
  ]);
  expect(half.audio_clips[0]).toMatchObject({ start_frame: 2, length_frames: 38 });
  // A light a frame was two lights every 25 ms, so it's four every 50 ms
  expect(half.layers[1].clips[0].speed).toBe(4);

  for (let frame = 0; frame < 60; frame += 3) {
    const before = composite(project, index, {}, {}, frame * 2, emptyAudioEnvelope(40));
    const after = composite(half, index, {}, {}, frame, emptyAudioEnvelope(20));
    expect(after, `frame ${frame}`).toEqual(before);
  }
  // There and back is where it started
  expect(changeFrameRate(half, 25).layers[1].clips[0]).toEqual(project.layers[1].clips[0]);
});
