/**
 * What a preview of a project draws, shared by the sequence editor and its pop-out so
 * they always show the same thing: the layout, 3D models and camera views it's drawn
 * with, the camera chosen, how loud the audio is, and the colours of each light.
 */
import type { Color, Layout, Mesh, Scene } from "#lib/client/index.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { fromStore } from "svelte/store";

import { loadLayout, loadMeshes, loadScenes } from "#lib/api.js";
import { importedFrames } from "#lib/importedFrames.js";
import { indexLayout } from "#lib/layout.js";
import { picturesLoaded } from "#lib/pictureEffect.js";
import { loadAudioEnvelope, loadPreviewData } from "#lib/previewLoaders.svelte.js";
import { composite } from "#lib/sequenceCompositor.js";
import { patterns } from "#lib/stores.js";

export class ProjectPreview {
  layout: Layout | undefined = $state.raw();
  readonly index = $derived(this.layout && indexLayout(this.layout));
  meshes: Mesh[] = $state.raw([]);
  scenes: Scene[] = $state.raw([]);
  readonly scenesByName: Record<string, Scene> = $derived(
    Object.fromEntries(this.scenes.map((s) => [s.name, s])),
  );
  /** The camera view chosen, or "" for the default one */
  sceneName = $state("");
  readonly scene: Scene | undefined = $derived(
    this.sceneName ? this.scenesByName[this.sceneName] : undefined,
  );

  /** How loud the audio is on each frame, for the audio-reactive effects */
  readonly audio;
  readonly #patterns = fromStore(patterns);
  // Imported frames and pictures arrive a few at a time, and are drawn as they do
  readonly #imported = fromStore(importedFrames);
  readonly #pictures = fromStore(picturesLoaded);

  /** The colours of each light on the frame shown */
  readonly colors: Color[] = $derived.by(() => this.colorsAt(this.frame()));

  /** Made as a component starts, as it keeps what it fetches up to date with the project */
  constructor(
    private project: () => SequenceProject | undefined,
    private frame: () => number,
  ) {
    this.audio = loadAudioEnvelope(project);
    loadPreviewData(project, () => this.index);
  }

  /** The colours of each light on `frame`, or none until there's a project and layout */
  colorsAt(frame: number): Color[] {
    void this.#imported.current;
    void this.#pictures.current;
    const project = this.project();
    if (!project || !this.index) return [];
    return composite(
      project,
      this.index,
      this.scenesByName,
      this.#patterns.current,
      frame,
      this.audio.current,
    );
  }

  /** Loads the layout, 3D models and camera views. What can't be loaded is said. */
  async load(): Promise<void> {
    const [layout, meshes, scenes] = await Promise.all([
      loadLayout(),
      loadMeshes(),
      loadScenes(),
    ]);
    if (layout) this.layout = layout;
    if (meshes) this.meshes = meshes;
    if (scenes) this.scenes = scenes;
  }

  /** Picks up a layout changed since, such as groups edited on the layout page in
   * another tab */
  async reloadLayout(): Promise<void> {
    if (!this.layout) return;
    const latest = await loadLayout();
    if (latest && latest.revision !== this.layout.revision) this.layout = latest;
  }
}
