<script lang="ts">
  import type { AudioEnvelope } from "#lib/audioEnvelope.js";
  import type { Mesh, Model, ModelGroup, Scene, Submodel } from "#lib/client/index.js";
  import type { DisplayNode } from "#lib/displayMap.js";
  import type { SequenceProject } from "#lib/sequenceProject.js";

  import { Canvas } from "@threlte/core";
  import { onDestroy, onMount, untrack } from "svelte";
  import * as THREE from "three";

  import { emptyAudioEnvelope, loadProjectAudioEnvelope } from "#lib/audioEnvelope.js";
  import {
    getDisplay,
    getProject,
    listMeshes,
    listModelGroups,
    listModels,
    listScenes,
    listSubmodels,
  } from "#lib/client/index.js";
  import VirtualDisplay from "#lib/components/VirtualDisplay.svelte";
  import { parseDisplayMap } from "#lib/displayMap.js";
  import { composite } from "#lib/sequenceCompositor.js";
  import { normalizeProject, totalFrames } from "#lib/sequenceProject.js";
  import { createPreviewChannel, patterns } from "#lib/stores.js";
  import { notify } from "#lib/utils.js";
  import { page } from "$app/state";

  const projectName = $derived(page.params.name ?? "");

  let project: SequenceProject | undefined = $state();
  let models: Model[] = $state([]);
  let groups: ModelGroup[] = $state([]);
  let submodels: Submodel[] = $state([]);
  let meshes: Mesh[] = $state([]);
  let scenes: Scene[] = $state([]);
  let displayNodes: DisplayNode[] = $state([]);
  let light = $state(5);
  let selectedSceneName = $state("");

  let sceneRef: ReturnType<typeof VirtualDisplay> | undefined = $state();

  const channel = createPreviewChannel(page.params.name ?? "");
  onDestroy(() => channel.close());

  const scenesByName = $derived(
    Object.fromEntries(scenes.map((s) => [s.name, s])) as Record<string, Scene>,
  );

  // Mirrors the main editor window's audio-envelope computation (see
  // `+page.svelte`) so audio-reactive effects render identically in the
  // popout - each window analyzes the track independently rather than
  // trying to share state across windows.
  let audioEnvelope: AudioEnvelope = $state(emptyAudioEnvelope(1));

  $effect(() => {
    const stepTimeMs = project?.step_time_ms;
    const frameCount = project ? untrack(() => totalFrames(project!)) : 1;

    // See the main editor's identical comment: this synchronous read is
    // what makes the effect re-run on a trim/move/file-swap, since the
    // decode/analysis itself happens in a promise, outside reactive
    // tracking.
    const clipsSignature = project?.audio_clips
      .map(
        (c) =>
          `${c.id}:${c.file}:${c.start_frame}:${c.length_frames}:${c.source_offset_seconds}`,
      )
      .join("|");

    if (!project || !stepTimeMs || !clipsSignature) {
      audioEnvelope = emptyAudioEnvelope(frameCount);
      return;
    }

    loadProjectAudioEnvelope(project.audio_clips, stepTimeMs, frameCount)
      .then((env) => {
        audioEnvelope = env;
      })
      .catch((err) => {
        notify(`Failed to analyze audio: ${err}`, "error");
        audioEnvelope = emptyAudioEnvelope(frameCount);
      });
  });

  const selectedScene = $derived(
    selectedSceneName ? scenesByName[selectedSceneName] : undefined,
  );

  $effect(() => {
    if (sceneRef && selectedScene) {
      sceneRef.restoreCamera(selectedScene);
    }
  });

  onMount(async () => {
    await Promise.all([
      loadProject(),
      loadModels(),
      loadGroups(),
      loadSubmodels(),
      loadMeshes(),
      loadScenes(),
      loadDisplay(),
    ]);
  });

  const loadProject = async () => {
    const { data, error } = await getProject({ path: { name: projectName } });
    if (data) {
      project = normalizeProject(data);
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  const loadModels = async () => {
    const { data, error } = await listModels();
    if (data) {
      models = data;
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  const loadGroups = async () => {
    const { data, error } = await listModelGroups();
    if (data) {
      groups = data;
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  const loadSubmodels = async () => {
    const { data, error } = await listSubmodels();
    if (data) {
      submodels = data;
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  const loadMeshes = async () => {
    const { data, error } = await listMeshes();
    if (data) {
      meshes = data;
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  const loadScenes = async () => {
    const { data, error } = await listScenes();
    if (data) {
      scenes = data;
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  const loadDisplay = async () => {
    const { data, error } = await getDisplay();
    if (data) {
      displayNodes = parseDisplayMap(data as string);
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  let colors = $derived(
    project
      ? composite(
          project,
          models,
          displayNodes,
          scenesByName,
          $patterns,
          groups,
          submodels,
          $channel.frame,
          audioEnvelope,
        )
      : [],
  );
</script>

<svelte:head>
  <title>LEDPlayr: Sequence Editor Popout - {projectName}</title>
</svelte:head>

<div class="relative h-screen w-screen">
  <label class="select select-sm absolute top-2 left-2 z-10">
    <span class="label">Camera</span>
    <select bind:value={selectedSceneName}>
      <option value="">Default view</option>
      {#each scenes as s (s.name)}
        <option value={s.name}>{s.name}</option>
      {/each}
    </select>
  </label>

  {#if project}
    <Canvas toneMapping={THREE.NoToneMapping}>
      <VirtualDisplay {colors} {light} {meshes} bind:this={sceneRef} />
    </Canvas>
  {/if}
</div>
