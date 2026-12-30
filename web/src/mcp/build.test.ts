import type { Layout, Scene } from "#lib/client/index.js";
import type { ClipInput } from "./build.js";

import { expect, it } from "vitest";

import { EFFECTS } from "#lib/effects.js";
import { indexLayout } from "#lib/layout.js";
import { project } from "#lib/testProjects.js";
import {
  buildClips,
  buildLayer,
  changeClip,
  checkProject,
  describeEffect,
  describeProject,
  effectOf,
  findTarget,
  usable,
} from "./build.js";
import { buildModel, modelInput } from "./shapes.js";

const model = (name: string, lights = 10) =>
  buildModel(
    modelInput.parse({
      name,
      shape: {
        type: "path",
        points: [
          [0, 0, 0],
          [1, 0, 0],
        ],
        lights,
      },
    }),
  );
const arch = { ...model("Arch"), id: "arch" };
const tree = {
  ...model("Tree"),
  id: "tree",
  submodels: [{ id: "star", name: "Star", nodes: [9] }],
};
const layout: Layout = {
  version: 1,
  revision: 1,
  controllers: [],
  models: [arch, tree],
  groups: [{ id: "both", name: "Both", members: [{ kind: "model", model_id: "arch" }] }],
};
const index = indexLayout(layout);
const scenes = [{ name: "Street" } as Scene];
const at25 = { step_time_ms: 25 };
const one = (input: ClipInput) => buildClips(input, at25, scenes)[0];
const effectIn = (input: Partial<ClipInput>) => {
  const { effect } = one({ effect: "solid", start: 0, end: 1, ...input });
  if (effect.kind !== "effect") throw new Error("It should be an effect");
  return effect;
};

it("finds what a layer's on by name, whatever its case, or ID", () => {
  expect(findTarget(index, "ALL")).toEqual({ type: "all" });
  expect(findTarget(index, "arch")).toEqual({ type: "model", model_id: "arch" });
  expect(findTarget(index, "Both")).toEqual({ type: "group", group_id: "both" });
  expect(findTarget(index, "tree / star")).toMatchObject({ submodel_id: "star" });
  expect(() => findTarget(index, "Roof")).toThrow("Models: Arch, Tree. Groups: Both");
});

it("refuses to guess between things with the same name", () => {
  const twice = indexLayout({ ...layout, models: [arch, { ...tree, name: "Both" }] });
  expect(() => findTarget(twice, "Both")).toThrow("use its ID");
});

it("makes every effect with its defaults, in every dimension", () => {
  for (const effect of EFFECTS.filter(usable)) {
    const { dimensions } = describeEffect(effect);
    for (const [dimension, { settings }] of Object.entries(dimensions)) {
      // What it says the defaults are can be given back
      const given = Object.fromEntries(
        Object.entries(settings).map(([key, s]) => [key, (s as { default: unknown }).default]),
      );
      const built = effectIn({
        effect: effect.id,
        dimension: dimension as "any",
        settings: given,
      });
      expect(built.params).toEqual(effect.variants[dimension as "any"]!.defaults());
    }
  }
});

it("sees a 2D effect from the front unless it's asked not to", () => {
  const fire = { effect: "fire", dimension: "2d" } as const;
  expect(effectIn(fire)).toMatchObject({ straight_on: true, projection_scene: null });
  expect(effectIn({ ...fire, camera: "Street" })).toMatchObject({
    straight_on: false,
    projection_scene: "Street",
  });
  expect(effectIn({ ...fire, top_down: true })).toMatchObject({ straight_on: false });
  expect(() => effectIn({ ...fire, camera: "Roof" })).toThrow("There's Street");
});

it.each([
  [{ settings: { colour: "#ffffff" } }, 'no setting "colour"'],
  [{ settings: { color: "red" } }, "should be a colour"],
  [{ settings: { color: null } }, "should be a colour"],
  [{ effect: "twinkle", settings: { density: 2 } }, "at most 1"],
  [{ effect: "twinkle", settings: { palette: [] } }, "list of colours"],
  [{ effect: "pattern", settings: { pattern: "plaid" } }, "one of spectral"],
  [{ dimension: "3d" as const }, "only any"],
  [{ effect: "sparkles" }, "no effect called"],
  [{ effect: "picture" }, "only for the web app"],
  [{ end: undefined }, "needs either start and end"],
  [{ transition_in: { kind: "fade" as const, seconds: 2 } }, "shorter than its transitions"],
  [
    { transition_in: { kind: "wipe" as const, seconds: 0.1, direction: "out" as const } },
    "not out",
  ],
])("refuses %j", (input, why) => {
  expect(() => effectIn(input)).toThrow(why);
});

it("puts a clip at several times, touching when they should", () => {
  const clips = buildClips(
    { effect: "solid", starts: [0.35, 0.95, 1.55], length: 0.6 },
    at25,
    scenes,
  );
  expect(clips.map((c) => [c.start_frame, c.length_frames])).toEqual([
    [14, 24],
    [38, 24],
    [62, 24],
  ]);
  expect(new Set(clips.map((c) => c.id)).size).toBe(3);
});

it("changes only what it's asked to of a clip", () => {
  const clip = one({ effect: "twinkle", start: 1, end: 3, settings: { density: 0.5 } });
  const later = changeClip(clip, { clip: clip.id, start: 2 }, 25, scenes);
  expect(later).toEqual({ ...clip, start_frame: 80, length_frames: 40 });

  const slower = changeClip(clip, { clip: clip.id, settings: { duration: 3 } }, 25, scenes);
  expect(slower.effect).toMatchObject({ params: { density: 0.5, duration: 3 } });
  expect(slower.id).toBe(clip.id);

  const other = changeClip(clip, { clip: clip.id, effect: "solid" }, 25, scenes);
  expect(other.effect).toMatchObject({ effect: "solid", dimension: "any" });
});

it("refuses clips that overlap or have no length", () => {
  const layer = (clips: ClipInput[]) => {
    const p = project();
    p.layers.push(buildLayer({ target: "Arch", clips }, p, index, scenes));
    return p;
  };
  const solid = (start: number, end: number) => ({ effect: "solid", start, end });
  expect(() => checkProject(layer([solid(1, 2), solid(0, 1)]))).not.toThrow();
  expect(() => checkProject(layer([solid(0, 2), solid(1, 3)]))).toThrow(
    "overlaps the one at 1 s",
  );
  expect(() => checkProject(layer([solid(10, 10)]))).toThrow("from 10 s to 10 s has no length");
});

it("describes a project in seconds and names", () => {
  const p = project();
  p.layers.push(
    buildLayer(
      {
        target: "Both",
        group_as_one: true,
        clips: [{ effect: "solid", start: 1, end: 2, settings: { color: "#ff8800" } }],
      },
      p,
      index,
      scenes,
    ),
  );
  expect(describeProject(p, index).layers[0]).toMatchObject({
    target: "Both",
    group_as_one: true,
    clips: [{ start: 1, end: 2, effect: "solid", settings: { color: "#ff8800" } }],
  });
  expect(effectOf("solid").id).toBe("solid");
});
