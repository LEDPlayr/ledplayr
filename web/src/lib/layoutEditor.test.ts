import type { Layout } from "#lib/client/index.js";
import type { Round } from "#lib/shapes/round.js";

import { beforeEach, expect, test, vi } from "vitest";

import { saveLayout } from "#lib/client/index.js";
import { LayoutEditor } from "#lib/layoutEditor.svelte.js";
import { ROUND_PRESETS } from "#lib/shapes/round.js";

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

const spiral = ROUND_PRESETS[0].shape;
const rings = (...counts: number[]): Round => ({
  ...spiral,
  winding: { type: "rings", counts },
});

/** One model with 3 rings of 4, and submodels for ring 3 and parts of rings 1 and 2 */
function ringEditor() {
  const e = new LayoutEditor({ ...layout, models: [] });
  const id = e.add("Tree", rings(4, 4, 4), [0, 0, 0]);
  const model = {
    ...e.model(id)!,
    submodels: [
      { id: "ring3", name: "Ring 3", strands: [2] },
      { id: "part1", name: "Part 1", nodes: [0, 3] },
      { id: "part2", name: "Part 2", nodes: [4, 7] },
    ],
  };
  return { id, e: new LayoutEditor({ ...layout, models: [model] }) };
}

test("new models get their own names", () => {
  const e = new LayoutEditor(layout);
  const names = [0, 1, 2].map(() => e.model(e.add("Cone", spiral, [1, 2, 3]))!.name);
  expect(names).toEqual(["Cone", "Cone 2", "Cone 3"]);
  expect(e.current.models.at(-1)).toMatchObject({
    strands: [100],
    placement: { position: [1, 2, 3] },
  });
});

test("a whole drag is one step to undo", () => {
  const e = new LayoutEditor({ ...layout, models: [] });
  const id = e.add("Cone", spiral, [0, 0, 0]);
  const before = e.current;
  for (const radius of [0.1, 0.2, 0.3]) {
    const outline = [spiral.outline[0], { height: 1.5, radius }];
    e.reshape(id, { ...spiral, outline }, radius > 0.1);
  }
  expect(e.model(id)?.shape).toMatchObject({ outline: [{}, { radius: 0.3 }] });
  e.undo();
  expect(e.current).toBe(before);
});

test("resizing a model with a shape changes its settings", () => {
  const e = new LayoutEditor({ ...layout, models: [] });
  const id = e.add("Cone", spiral, [0, 0, 0]);
  e.resize(id, 2);
  expect(e.model(id)?.shape).toMatchObject({ outline: [{ radius: 0.8 }, { height: 3 }] });
  expect(e.model(id)?.nodes).toHaveLength(100);
});

test("submodels stay on the same rings when the number of lights changes", () => {
  const { e, id } = ringEditor();
  const shape = rings(6, 4, 8);
  expect(e.effectsOf(id, shape).submodels).toEqual(["Part 1"]);
  e.reshape(id, shape);
  expect(e.model(id)?.submodels).toMatchObject([
    { strands: [2] },
    { nodes: [0, 3] },
    { nodes: [6, 9] },
  ]);
});

test("submodels keep what still exists", () => {
  const { e, id } = ringEditor();
  const shape = rings(2);
  expect(e.effectsOf(id, shape).submodels).toEqual(["Ring 3", "Part 1", "Part 2"]);
  e.reshape(id, shape);
  expect(e.model(id)?.submodels).toMatchObject([
    { strands: [] },
    { nodes: [0] },
    { nodes: [] },
  ]);
});

test("changing the outline doesn't affect submodels, but changing the order does", () => {
  const { e, id } = ringEditor();
  const shape = rings(4, 4, 4);
  const wider = { ...shape, outline: [{ height: 0, radius: 2 }, shape.outline[1]] };
  expect(e.effectsOf(id, wider).submodels).toEqual([]);
  expect(e.effectsOf(id, { ...shape, fromTop: true }).submodels).toHaveLength(3);
  expect(e.effectsOf(id, spiral).submodels).toHaveLength(3);
});

test("lights that no longer exist are taken off their controllers", () => {
  const start = wiredLayout();
  const a = { model_id: "a" };
  const wiring = [
    { ...a, range: { start: 1, count: 1 } },
    { skip: 1, channels_per_node: 3 },
    { ...a, range: { start: 0, count: 1 } },
  ];
  const controllers = start.controllers.map((c) => (c.id === "c0" ? { ...c, wiring } : c));
  const e = new LayoutEditor({ ...start, controllers });
  expect(e.effectsOf("a", rings(1))).toEqual({ submodels: ["Top"], controllers: ["c0"] });
  e.reshape("a", rings(1));
  expect(e.current.controllers[0].wiring).toEqual(wiring.slice(1));
});

test("groups are edited like everything else, and can be undone", () => {
  const e = new LayoutEditor(layout);
  const id = e.addGroup([{ kind: "model", model_id: "a" }]);
  expect(e.group(id)?.name).toBe("New group");
  expect(e.group(e.addGroup())?.name).toBe("New group 2");

  e.toggleModel(id, "b");
  e.toggleModel(id, "a");
  expect(e.group(id)?.members).toEqual([{ kind: "model", model_id: "b" }]);
  e.toggleModel(id, "missing");
  expect(e.group(id)?.members).toHaveLength(1);

  e.renameGroup(id, "  Trees ");
  expect(e.group(id)?.name).toBe("Trees");
  e.removeGroup(id);
  expect(e.group(id)).toBeUndefined();

  e.undo();
  e.undo();
  expect(e.group(id)?.name).toBe("New group");
  expect(e.dirty).toBe(true);
});

test("deleting a model takes it out of groups", () => {
  const e = new LayoutEditor(layout);
  const id = e.addGroup([
    { kind: "model", model_id: "a" },
    { kind: "model", model_id: "b" },
  ]);
  e.remove("a");
  expect(e.group(id)?.members).toEqual([{ kind: "model", model_id: "b" }]);
});
