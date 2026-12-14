/**
 * The project open in the sequence editor, with its history to undo, loaded from and
 * saved to the server.
 */
import type { SequenceProject } from "#lib/sequenceProject.js";

import { untrack } from "svelte";

import { getProject, saveProject } from "#lib/client/index.js";
import { SnapshotHistory } from "#lib/history.svelte.js";
import { projectFingerprint } from "#lib/projectFingerprint.js";
import { normalizeProject, totalFrames } from "#lib/sequenceProject.js";
import { notify } from "#lib/utils.js";

export class EditorDocument {
  project: SequenceProject | undefined = $state();
  history: SnapshotHistory<SequenceProject> | undefined = $state.raw();
  saving = $state(false);

  constructor(private name: string) {}

  /** Changed since it was loaded or saved */
  get dirty(): boolean {
    return !!this.history?.dirty;
  }

  #snapshot() {
    return $state.snapshot(this.project) as SequenceProject;
  }

  /**
   * Records the project as it is. Called from an effect, so every change is recorded,
   * whatever made it. Ones close together, like the moves of a slider or typing in a
   * field, are one step to undo. Nothing's recorded while `holding`, as when a clip's
   * dragged, which is one change when it's let go.
   */
  recordChanges(holding: boolean) {
    if (!this.project || !this.history) return;
    // Read whole, so the effect runs again on any change
    const now = this.#snapshot();
    if (holding) return;
    untrack(() => this.history?.record(now, true));
  }

  /** Records a change as a step of its own, however soon after the last it comes */
  commit = () => {
    if (this.project && this.history) this.history.record(this.#snapshot());
  };

  undo = () => {
    const restored = this.history?.undo();
    if (restored) this.project = restored;
  };

  redo = () => {
    const restored = this.history?.redo();
    if (restored) this.project = restored;
  };

  async load(): Promise<boolean> {
    const { data, error } = await getProject({ path: { name: this.name } });
    if (error) notify(`${error.error}`, "error");
    if (!data) return false;
    this.project = normalizeProject(data);
    this.history = new SnapshotHistory(this.#snapshot());
    return true;
  }

  save = async () => {
    const { project, history } = this;
    if (!project || !history || this.saving) return;

    // What's saved is what's been recorded, so it's marked as saved afterwards
    const body = this.#snapshot();
    history.record(body);
    const checkpoint = history.checkpoint();
    // The duration saved covers every clip, as it's what the list of projects shows. It's
    // only a floor for `totalFrames()` while editing, so it isn't changed here.
    body.duration_frames = totalFrames(body);
    // So the list of projects can tell whether it's been baked as it is
    body.fingerprint = projectFingerprint(body);

    this.saving = true;
    const { error } = await saveProject({
      path: { name: this.name },
      body: body as unknown as Record<string, unknown>,
    });
    this.saving = false;

    if (error) {
      notify(`${error.error}`, "error");
    } else {
      history.markSaved(checkpoint);
      notify("Project saved", "success");
    }
  };
}
