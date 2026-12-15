import type { Layout, Scene } from "#lib/client/index.js";

import { beforeEach, expect, test, vi } from "vitest";

import { loadLayout, loadMeshes, loadScenes } from "#lib/api.js";
import { ProjectPreview } from "#lib/projectPreview.svelte.js";
import { clip, project } from "#lib/testProjects.js";

vi.mock("#lib/api.js", () => ({
  loadLayout: vi.fn(),
  loadMeshes: vi.fn(),
  loadScenes: vi.fn(),
  failed: vi.fn(),
}));

const model = (id: string, lights: number): Layout["models"][number] => ({
  id,
  name: id,
  channels_per_node: 3,
  nodes: Array.from({ length: lights }, () => [0, 0, 0]),
  strands: [lights],
  placement: { position: [0, 0, 0], rotation: [0, 0, 0] },
  submodels: [],
});
const layout = (revision: number): Layout => ({
  version: 1,
  revision,
  controllers: [],
  groups: [],
  models: [model("a", 2), model("b", 3)],
});
const scene = (name: string) => ({ name }) as Scene;

const RED = { r: 255, g: 0, b: 0 };
const OFF = { r: 0, g: 0, b: 0 };

beforeEach(() => {
  vi.mocked(loadLayout).mockResolvedValue(layout(1));
  vi.mocked(loadMeshes).mockResolvedValue([]);
  vi.mocked(loadScenes).mockResolvedValue([scene("Front"), scene("Side")]);
});

test("it loads what it draws with", async () => {
  const preview = new ProjectPreview(
    () => undefined,
    () => 0,
  );
  await preview.load();
  expect(preview.index?.nodes).toHaveLength(5);
  expect(preview.scenes.map((s) => s.name)).toEqual(["Front", "Side"]);
  expect(Object.keys(preview.scenesByName)).toEqual(["Front", "Side"]);
});

test("what couldn't be loaded keeps what it had", async () => {
  const preview = new ProjectPreview(
    () => undefined,
    () => 0,
  );
  await preview.load();
  vi.mocked(loadScenes).mockResolvedValue(undefined);
  await preview.load();
  expect(preview.scenes).toHaveLength(2);
});

test("the chosen camera is found by its name", async () => {
  const preview = new ProjectPreview(
    () => undefined,
    () => 0,
  );
  await preview.load();
  expect(preview.scene).toBeUndefined();
  preview.sceneName = "Side";
  expect(preview.scene?.name).toBe("Side");
});

test("the colours are the project's on the frame shown", async () => {
  let frame = 0;
  const preview = new ProjectPreview(
    () => project([clip("a", 0, 10)]),
    () => frame,
  );
  expect(preview.colors).toEqual([]);
  await preview.load();
  expect(preview.colors).toEqual(Array(5).fill(RED));
  frame = 20;
  expect(preview.colorsAt(frame)).toEqual(Array(5).fill(OFF));
});

test("a layout's picked up again only when it's changed", async () => {
  const preview = new ProjectPreview(
    () => undefined,
    () => 0,
  );
  await preview.load();
  const first = preview.layout;
  await preview.reloadLayout();
  expect(preview.layout).toBe(first);
  vi.mocked(loadLayout).mockResolvedValue(layout(2));
  await preview.reloadLayout();
  expect(preview.layout?.revision).toBe(2);
});
