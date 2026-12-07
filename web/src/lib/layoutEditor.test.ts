import type { Layout } from "#lib/client/index.js";

import { beforeEach, expect, test, vi } from "vitest";

import { saveLayout } from "#lib/client/index.js";
import { LayoutEditor } from "#lib/layoutEditor.svelte.js";

vi.mock("#lib/client/index.js", () => ({ saveLayout: vi.fn() }));
vi.mock("#lib/utils.js", () => {
  let id = 0;
  return { newId: () => `new${id++}` };
});
const save = vi.mocked(saveLayout);

const layout: Layout = {
  version: 1,
  revision: 5,
  controllers: [],
  groups: [],
  models: ["a", "b"].map((id) => ({
    id,
    name: id,
    channels_per_node: 3,
    nodes: [
      [0, 0, 0],
      [1, 2, 3],
    ],
    strands: [2],
    placement: { position: [0, 0, 0], rotation: [0, 0, 0] },
    submodels: [],
  })),
};

/** Make the server accept a save, as the revision it was sent plus one */
function acceptSaves() {
  save.mockImplementation((async ({ body }: { body: Layout }) => ({
    data: { ...body, revision: body.revision + 1 },
  })) as never);
}

beforeEach(() => {
  save.mockReset();
});

test("undo and redo step through changes", () => {
  const e = new LayoutEditor(layout);
  e.rename("a", "one");
  e.place("a", { position: [1, 0, 0], rotation: [0, 0, 0] });

  e.undo();
  expect(e.model("a")).toMatchObject({ name: "one", placement: { position: [0, 0, 0] } });
  e.undo();
  expect(e.model("a")?.name).toBe("a");
  expect(e.canUndo).toBe(false);
  e.redo();
  e.redo();
  expect(e.model("a")?.placement.position).toEqual([1, 0, 0]);
  expect(e.canRedo).toBe(false);
});

test("a new change clears redo", () => {
  const e = new LayoutEditor(layout);
  e.rename("a", "one");
  e.undo();
  e.rename("a", "two");
  expect(e.canRedo).toBe(false);
});

test("undoing everything leaves nothing to save", () => {
  const e = new LayoutEditor(layout);
  expect(e.dirty).toBe(false);
  e.rename("a", "one");
  expect(e.dirty).toBe(true);
  e.undo();
  expect(e.dirty).toBe(false);
});

test("changes that do nothing aren't recorded", () => {
  const e = new LayoutEditor(layout);
  e.rename("a", "  a ");
  e.rename("a", " ");
  e.place("a", { position: [0, 0, 0], rotation: [0, 0, 0] });
  e.place("a", { position: [NaN, 0, 0], rotation: [0, 0, 0] });
  for (const factor of [1, 0, -1, NaN, Infinity]) e.resize("a", factor);
  expect(e.canUndo).toBe(false);
});

test("changes only affect one model, and never the original", () => {
  const before = structuredClone(layout);
  const e = new LayoutEditor(layout);
  e.resize("a", 2);
  expect(e.model("a")?.nodes[1]).toEqual([2, 4, 6]);
  expect(e.model("b")).toBe(layout.models[1]);
  expect(layout).toEqual(before);
});

test("saving again after undoing uses the new revision", async () => {
  acceptSaves();
  const e = new LayoutEditor(layout);
  e.rename("a", "one");
  expect(await e.save()).toBeUndefined();
  expect(e.dirty).toBe(false);

  e.undo();
  expect(e.dirty).toBe(true);
  await e.save();
  expect(save.mock.calls.map(([options]) => options.body.revision)).toEqual([5, 6]);
  expect(save.mock.lastCall?.[0].body.models[0].name).toBe("a");
});

test("changes made during a save still need saving", async () => {
  acceptSaves();
  const e = new LayoutEditor(layout);
  e.rename("a", "one");
  const saving = e.save();
  e.rename("a", "two");
  await saving;
  expect(e.dirty).toBe(true);
});

test("a failed save keeps the changes", async () => {
  save.mockResolvedValue({ error: { status: "error", error: "Changed" } } as never);
  const e = new LayoutEditor(layout);
  e.rename("a", "one");
  expect(await e.save()).toBe("Changed");
  expect(e.dirty).toBe(true);
  expect(e.model("a")?.name).toBe("one");
});

/** "a" has a submodel, and is wired and grouped alongside "b" */
function wiredLayout(): Layout {
  const [a, b] = layout.models;
  const controller = { address: "10.0.0.1", enabled: true };
  return {
    ...layout,
    models: [{ ...a, submodels: [{ id: "s", name: "Top", nodes: [1] }] }, b],
    controllers: [
      {
        ...controller,
        id: "c0",
        name: "c0",
        wiring: [{ model_id: "a" }, { skip: 2, channels_per_node: 3 }, { model_id: "b" }],
      },
      { ...controller, id: "c1", name: "c1", wiring: [] },
    ],
    groups: [
      {
        id: "g",
        name: "g",
        members: [
          { kind: "submodel", model_id: "a", submodel_id: "s" },
          { kind: "model", model_id: "b" },
        ],
      },
    ],
  };
}

test("a duplicate is independent and not wired", () => {
  const e = new LayoutEditor(wiredLayout());
  const copy = e.model(e.duplicate("a"))!;
  expect(copy).toMatchObject({ name: "a 2", placement: { position: [1.1, 0, 0] } });
  expect(copy.submodels[0]).toMatchObject({ name: "Top", nodes: [1] });
  expect(copy.submodels[0].id).not.toBe("s");
  expect(e.current.controllers[0].wiring).toHaveLength(3);

  e.resize(copy.id, 2);
  expect(e.model("a")?.nodes[1]).toEqual([1, 2, 3]);
  expect(e.model(e.duplicate(copy.id))?.name).toBe("a 3");
});

test("deleting a model removes everything that refers to it", () => {
  const before = wiredLayout();
  const e = new LayoutEditor(before);
  e.remove("a");
  expect(JSON.stringify(e.current)).not.toContain('"a"');
  expect(e.current.controllers[0].wiring).toEqual([
    { skip: 2, channels_per_node: 3 },
    { model_id: "b" },
  ]);
  expect(e.current.groups[0].members).toEqual([{ kind: "model", model_id: "b" }]);
  e.undo();
  expect(e.current).toBe(before);
});

test("wiring moves a model rather than copying it", () => {
  const e = new LayoutEditor(wiredLayout());
  e.wire("a", "c1");
  expect(e.current.controllers.map((c) => c.wiring.length)).toEqual([2, 1]);
  e.wire("a", undefined);
  expect(e.current.controllers.map((c) => c.wiring.length)).toEqual([2, 0]);
});
