import type { Layout, Model, Placement } from "#lib/client/index.js";

import { saveLayout } from "#lib/client/index.js";

const MAX_HISTORY = 200;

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

  /** Make a model without a shape bigger or smaller by moving its lights */
  resize(id: string, factor: number) {
    if (!(factor > 0) || !Number.isFinite(factor) || factor === 1) return;
    this.#changeModel(id, (m) => ({
      ...m,
      nodes: m.nodes.map((n) => n.map((v) => v * factor)),
    }));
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
