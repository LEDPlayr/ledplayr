const MAX_HISTORY = 200;

/**
 * Undo and redo over states that are never changed in place: each change is a new state,
 * and the old ones are kept as they were.
 */
export class History<T> {
  #current: T = $state.raw()!;
  #saved: T = $state.raw()!;
  #undo: T[] = $state.raw([]);
  #redo: T[] = $state.raw([]);

  constructor(initial: T) {
    this.#current = initial;
    this.#saved = initial;
  }

  get current(): T {
    return this.#current;
  }

  /** Changed since the state last saved */
  get dirty(): boolean {
    return this.#current !== this.#saved;
  }

  get canUndo(): boolean {
    return this.#undo.length > 0;
  }

  get canRedo(): boolean {
    return this.#redo.length > 0;
  }

  /** A new step to undo */
  change(next: T) {
    this.#undo = [...this.#undo, this.#current].slice(-MAX_HISTORY);
    this.#redo = [];
    this.#current = next;
  }

  /** Replace the current state, as part of the last step */
  amend(next: T) {
    this.#current = next;
  }

  undo() {
    const previous = this.#undo.at(-1);
    if (previous === undefined) return;
    this.#undo = this.#undo.slice(0, -1);
    this.#redo = [...this.#redo, this.#current];
    this.#current = previous;
  }

  /** Undo everything since `state` was current */
  undoTo(state: T) {
    while (this.canUndo && this.#current !== state) this.undo();
  }

  redo() {
    const next = this.#redo.at(-1);
    if (next === undefined) return;
    this.#redo = this.#redo.slice(0, -1);
    this.#undo = [...this.#undo, this.#current];
    this.#current = next;
  }

  /** `state` is what's saved now. It's usually `current`, unless editing went on while
   * it was being saved. */
  markSaved(state: T = this.#current) {
    this.#saved = state;
  }
}

/** Changes closer together than this are one step to undo, like the moves of a slider */
export const COALESCE_MS = 500;

/**
 * Undo and redo for state that's changed in place, such as a deep `$state`. Give it a
 * copy of the state after each change, and it keeps the ones that differ. Restore with
 * the copies `undo` and `redo` return, never the ones it keeps.
 */
export class SnapshotHistory<T> {
  #history: History<T>;
  #json: string;
  #lastAt = -Infinity;
  #now: () => number;

  constructor(initial: T, now: () => number = () => performance.now()) {
    this.#history = new History(structuredClone(initial));
    this.#json = JSON.stringify(initial);
    this.#now = now;
  }

  get dirty() {
    return this.#history.dirty;
  }
  get canUndo() {
    return this.#history.canUndo;
  }
  get canRedo() {
    return this.#history.canRedo;
  }

  /**
   * Keep `state` if it's changed. With `coalesce`, it joins the last step if that was
   * only just recorded; otherwise it's a step of its own.
   */
  record(state: T, coalesce = false) {
    const json = JSON.stringify(state);
    if (json === this.#json) return;
    const copy = structuredClone(state);
    const now = this.#now();
    if (coalesce && now - this.#lastAt < COALESCE_MS && this.#history.canUndo) {
      this.#history.amend(copy);
    } else {
      this.#history.change(copy);
    }
    this.#json = json;
    this.#lastAt = coalesce ? now : -Infinity;
  }

  /** The state to go back to, or `undefined` if there's nothing to undo */
  undo(): T | undefined {
    if (!this.canUndo) return undefined;
    this.#history.undo();
    return this.#restored();
  }

  redo(): T | undefined {
    if (!this.canRedo) return undefined;
    this.#history.redo();
    return this.#restored();
  }

  /** Ends the step that's recorded now, so later changes can't join it, and returns a
   * mark for it to pass to `markSaved` once it's been saved */
  checkpoint(): unknown {
    this.#lastAt = -Infinity;
    return this.#history.current;
  }

  /** What was recorded at `checkpoint`, from before saving, is what's saved now */
  markSaved(checkpoint: unknown) {
    this.#history.markSaved(checkpoint as T);
    // Changes after a save are a new step, so undo can get back to it
    this.#lastAt = -Infinity;
  }

  #restored(): T {
    this.#json = JSON.stringify(this.#history.current);
    this.#lastAt = -Infinity;
    return structuredClone(this.#history.current);
  }
}
