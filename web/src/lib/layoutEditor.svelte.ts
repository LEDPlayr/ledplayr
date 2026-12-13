import type {
  Controller,
  Group,
  GroupMember,
  Layout,
  Model,
  Placement,
} from "#lib/client/index.js";
import type { Shape } from "#lib/shapes/shape.js";

import { saveLayout } from "#lib/client/index.js";
import { isWiredInParts, reshapeModel, trimWiring } from "#lib/shapes/reshape.js";
import { generate, scaleShape, shapeOf } from "#lib/shapes/shape.js";
import { newId } from "#lib/utils.js";

const MAX_HISTORY = 200;

function withoutModel(controller: Controller, modelId: string): Controller {
  const wiring = controller.wiring.filter((w) => !("model_id" in w) || w.model_id !== modelId);
  return { ...controller, wiring };
}

/** "Tree" becomes "Tree 2", and "Tree 2" becomes "Tree 3" */
function uniqueName(name: string, taken: string[]): string {
  const [, base, number] = /^(.*?)(?: (\d+))?$/.exec(name) ?? [name, name];
  let next = number ? Number(number) + 1 : 2;
  while (taken.includes(`${base} ${next}`)) next++;
  return `${base} ${next}`;
}

/**
 * A layout being edited, with undo and redo. Nothing reaches the server until
 * `save()`.
 *
 * Every change makes a new `Layout` that shares whatever didn't change, so
 * keeping the old ones for undo is cheap. Never modify one in place.
 */
export class LayoutEditor {
  current: Layout = $state.raw()!;
  #saved: Layout = $state.raw()!;
  #undo: Layout[] = $state.raw([]);
  #redo: Layout[] = $state.raw([]);
  // Kept apart from the layouts themselves, as undoing past a save mustn't
  // bring back an old revision
  #revision: number;

  readonly dirty = $derived(this.current !== this.#saved);
  readonly canUndo = $derived(this.#undo.length > 0);
  readonly canRedo = $derived(this.#redo.length > 0);

  constructor(layout: Layout) {
    this.current = layout;
    this.#saved = layout;
    this.#revision = layout.revision;
  }

  #change(next: Layout) {
    this.#undo = [...this.#undo, this.current].slice(-MAX_HISTORY);
    this.#redo = [];
    this.current = next;
  }

  #changeModel(id: string, change: (model: Model) => Model) {
    const models = this.current.models.map((m) => (m.id === id ? change(m) : m));
    this.#change({ ...this.current, models });
  }

  undo() {
    const previous = this.#undo.at(-1);
    if (!previous) return;
    this.#undo = this.#undo.slice(0, -1);
    this.#redo = [...this.#redo, this.current];
    this.current = previous;
  }

  /** Undo everything since a layout that was `current` */
  undoTo(layout: Layout) {
    while (this.canUndo && this.current !== layout) this.undo();
  }

  redo() {
    const next = this.#redo.at(-1);
    if (!next) return;
    this.#redo = this.#redo.slice(0, -1);
    this.#undo = [...this.#undo, this.current];
    this.current = next;
  }

  model(id: string | undefined): Model | undefined {
    return this.current.models.find((m) => m.id === id);
  }

  rename(id: string, name: string) {
    const trimmed = name.trim();
    if (!trimmed || trimmed === this.model(id)?.name) return;
    this.#changeModel(id, (m) => ({ ...m, name: trimmed }));
  }

  place(id: string, placement: Placement) {
    const old = this.model(id)?.placement;
    const same =
      old &&
      placement.position.every((v, i) => v === old.position[i]) &&
      placement.rotation.every((v, i) => v === old.rotation[i]);
    if (same || ![...placement.position, ...placement.rotation].every(Number.isFinite)) return;
    this.#changeModel(id, (m) => ({ ...m, placement }));
  }

  /** Make a model bigger or smaller, with the same number of lights */
  resize(id: string, factor: number) {
    if (!(factor > 0) || !Number.isFinite(factor) || factor === 1) return;
    const model = this.model(id);
    const shape = model && shapeOf(model);
    if (shape) {
      this.reshape(id, scaleShape(shape, factor));
      return;
    }
    this.#changeModel(id, (m) => ({
      ...m,
      nodes: m.nodes.map((n) => n.map((v) => v * factor)),
    }));
  }

  /** Add a model made from a shape. Returns its ID. */
  add(name: string, shape: Shape, position: [number, number, number]): string {
    const names = this.current.models.map((m) => m.name);
    const model: Model = {
      id: newId(),
      name: names.includes(name) ? uniqueName(name, names) : name,
      channels_per_node: 3,
      shape: { ...shape },
      ...generate(shape),
      placement: { position, rotation: [0, 0, 0] },
      submodels: [],
    };
    this.#change({ ...this.current, models: [...this.current.models, model] });
    return model.id;
  }

  /** Replace a model's lights with a shape, keeping everything that refers to it */
  rebuild(id: string, shape: Shape, placement: Placement) {
    this.reshape(id, shape);
    const models = this.current.models.map((m) => (m.id === id ? { ...m, placement } : m));
    this.current = { ...this.current, models };
  }

  /** What changing a model's shape would do to other things, to ask about first */
  effectsOf(id: string, shape: Shape): { submodels: string[]; controllers: string[] } {
    const model = this.model(id);
    if (!model) return { submodels: [], controllers: [] };
    const reshaped = reshapeModel(model, shape);
    const resized = reshaped.model.nodes.length !== model.nodes.length;
    const split = this.current.controllers.filter((c) => resized && isWiredInParts(c, id));
    return {
      submodels: reshaped.affected.map((s) => s.name),
      controllers: split.map((c) => c.name),
    };
  }

  /**
   * Change the settings a model's lights are generated from. Set `amend` to add
   * to the last change, so that a whole drag is one step to undo.
   */
  reshape(id: string, shape: Shape, amend = false) {
    const old = this.model(id);
    if (!old) return;
    const { model } = reshapeModel(old, shape);
    const next = {
      ...this.current,
      models: this.current.models.map((m) => (m.id === id ? model : m)),
      controllers: this.current.controllers.map((c) => trimWiring(c, id, model.nodes.length)),
    };
    if (amend) this.current = next;
    else this.#change(next);
  }

  /** Copy a model, with its own submodels, and put it alongside. Returns the
   * new model's ID. */
  duplicate(id: string): string | undefined {
    const original = this.model(id);
    if (!original) return undefined;

    const xs = original.nodes.map((n) => n[0]);
    const width = xs.length > 0 ? Math.max(...xs) - Math.min(...xs) : 0;
    const [x, y, z] = original.placement.position;
    const names = this.current.models.map((m) => m.name);
    const copy: Model = {
      ...original,
      id: newId(),
      name: uniqueName(original.name, names),
      placement: { ...original.placement, position: [x + width + 0.1, y, z] },
      submodels: original.submodels.map((s) => ({ ...s, id: newId() })),
    };
    this.#change({ ...this.current, models: [...this.current.models, copy] });
    return copy.id;
  }

  /** Delete a model, and take it off its controllers and out of its groups */
  remove(id: string) {
    if (!this.model(id)) return;
    const { models, controllers, groups } = this.current;
    this.#change({
      ...this.current,
      models: models.filter((m) => m.id !== id),
      controllers: controllers.map((c) => withoutModel(c, id)),
      groups: groups.map((g) => ({
        ...g,
        members: g.members.filter((m) => m.model_id !== id),
      })),
    });
  }

  /** Move a model to the end of a controller, or off every controller */
  wire(id: string, controllerId: string | undefined) {
    if (!this.model(id)) return;
    const controllers = this.current.controllers.map((c) => {
      const without = withoutModel(c, id);
      return c.id === controllerId
        ? { ...without, wiring: [...without.wiring, { model_id: id }] }
        : without;
    });
    this.#change({ ...this.current, controllers });
  }

  group(id: string | undefined): Group | undefined {
    return this.current.groups.find((g) => g.id === id);
  }

  #changeGroup(id: string, change: (group: Group) => Group) {
    const groups = this.current.groups.map((g) => (g.id === id ? change(g) : g));
    this.#change({ ...this.current, groups });
  }

  /** Add a group. Returns its ID. */
  addGroup(members: GroupMember[] = []): string {
    const names = this.current.groups.map((g) => g.name);
    const group: Group = {
      id: newId(),
      name: names.includes("New group") ? uniqueName("New group", names) : "New group",
      members,
    };
    this.#change({ ...this.current, groups: [...this.current.groups, group] });
    return group.id;
  }

  renameGroup(id: string, name: string) {
    const trimmed = name.trim();
    if (!trimmed || trimmed === this.group(id)?.name) return;
    this.#changeGroup(id, (g) => ({ ...g, name: trimmed }));
  }

  /** Replace a group's members, in the order effects cascade through them */
  setMembers(id: string, members: GroupMember[]) {
    this.#changeGroup(id, (g) => ({ ...g, members }));
  }

  /** Add a whole model to the end of a group, or take it out if it's there */
  toggleModel(id: string, modelId: string) {
    const group = this.group(id);
    if (!group || !this.model(modelId)) return;
    const whole = (m: GroupMember) => m.kind === "model" && m.model_id === modelId;
    const members = group.members.some(whole)
      ? group.members.filter((m) => !whole(m))
      : [...group.members, { kind: "model" as const, model_id: modelId }];
    this.setMembers(id, members);
  }

  removeGroup(id: string) {
    if (!this.group(id)) return;
    const groups = this.current.groups.filter((g) => g.id !== id);
    this.#change({ ...this.current, groups });
  }

  /** Returns an error message if the layout couldn't be saved */
  async save(): Promise<string | undefined> {
    // Editing can continue while this is in progress
    const saving = this.current;
    const { data, error } = await saveLayout({
      body: { ...saving, revision: this.#revision },
    });
    if (!data) return error?.error ?? "The layout couldn't be saved";

    this.#revision = data.revision;
    this.#saved = saving;
    return undefined;
  }
}
