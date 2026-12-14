<script lang="ts">
  import type { AudioEnvelope } from "#lib/audioEnvelope.js";
  import type { Layout, Mesh, Scene } from "#lib/client/index.js";
  import type { SequenceProject } from "#lib/sequenceProject.js";

  import PhPlugsDuotone from "~icons/ph/plugs-duotone";
  import PhXDuotone from "~icons/ph/x-duotone";

  import { Canvas } from "@threlte/core";
  import { onDestroy, onMount, untrack } from "svelte";

  import { emptyAudioEnvelope, loadProjectAudioEnvelope } from "#lib/audioEnvelope.js";
  import { getProject, listMeshes, listScenes } from "#lib/client/index.js";
  import VirtualDisplay from "#lib/components/VirtualDisplay.svelte";
  import { importedFrames, loadImportedFrames } from "#lib/importedFrames.js";
  import { indexLayout, loadLayout } from "#lib/layout.js";
  import { loadProjectPatterns } from "#lib/patterns.js";
  import { loadProjectPictures, picturesLoaded } from "#lib/pictureEffect.js";
  import { HEARTBEAT_MS, isOpen, popoutChannel } from "#lib/popout.js";
  import { composite } from "#lib/sequenceCompositor.js";
  import { normalizeProject, totalFrames } from "#lib/sequenceProject.js";
  import { createPreviewChannel, patterns } from "#lib/stores.js";
  import { notify } from "#lib/utils.js";
  import { page } from "$app/state";

  const projectName = $derived(page.params.name ?? "");

  let project: SequenceProject | undefined = $state();
  let layout: Layout | undefined = $state.raw();
  const index = $derived(layout && indexLayout(layout));
  let meshes: Mesh[] = $state([]);
  let scenes: Scene[] = $state([]);
  let selectedSceneName = $state("");

  let sceneRef: ReturnType<typeof VirtualDisplay> | undefined = $state();

  const channel = createPreviewChannel(page.params.name ?? "");
  onDestroy(() => channel.close());

  // Tells the editor this window's open, so it can hide its own preview, and takes the
  // project from it as it's edited, saved or not
  const editor = popoutChannel(page.params.name ?? "");
  /** Set once the editor's sent the project, which is newer than the saved one */
  let fromEditor = false;
  /** When the editor was last heard from, on this window's clock. It's given until its
   * first heartbeat to be heard from, as this window opens. */
  let editorHeard: number | undefined = $state(Date.now());
  let editorClock = $state(Date.now());
  const editorOpen = $derived(isOpen(editorHeard, editorClock));
  editor.listen((message) => {
    if (message.type === "editorClosed") editorHeard = undefined;
    else editorHeard = editorClock = Date.now();

    if (message.type === "hello") editor.send({ type: "open" });
    else if (message.type === "close") window.close();
    else if (message.type === "project") {
      fromEditor = true;
      project = normalizeProject(message.project);
    }
  });
  onMount(() => {
    editor.send({ type: "open" });
    const beating = setInterval(() => {
      editorClock = Date.now();
      editor.send({ type: "open" });
    }, HEARTBEAT_MS);
    const closing = () => editor.send({ type: "closed" });
    window.addEventListener("pagehide", closing);
    return () => {
      clearInterval(beating);
      window.removeEventListener("pagehide", closing);
      closing();
      editor.close();
    };
  });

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
      loadLayout().then((l) => {
        layout = l;
      }),
      loadMeshes(),
      loadScenes(),
    ]);
  });

  const loadProject = async () => {
    const { data, error } = await getProject({ path: { name: projectName } });
    if (data && !fromEditor) {
      project = normalizeProject(data);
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

  $effect(() => {
    if (project && index) loadProjectPatterns(project, index);
  });

  $effect(() => {
    if (project && index) loadImportedFrames(project, index);
  });

  $effect(() => {
    if (project) loadProjectPictures(project);
  });

  let colors = $derived.by(() => {
    // Imported frames arrive a few at a time
    void $importedFrames;
    void $picturesLoaded;
    return project && index
      ? composite(project, index, scenesByName, $patterns, $channel.frame, audioEnvelope)
      : [];
  });
</script>

<svelte:head>
  <title>LEDPlayr: Sequence Editor Popout - {projectName}</title>
</svelte:head>

<div class="fixed inset-0 overflow-hidden bg-neutral-900">
  <label class="select select-sm absolute top-2 left-2 z-10">
    <span class="label">Camera</span>
    <select bind:value={selectedSceneName}>
      <option value="">Default view</option>
      {#each scenes as s (s.name)}
        <option value={s.name}>{s.name}</option>
      {/each}
    </select>
  </label>

  {#if project && index}
    <Canvas>
      <VirtualDisplay {index} {colors} {meshes} bind:this={sceneRef} />
    </Canvas>
  {/if}

  {#if !editorOpen}
    <div
      class="absolute inset-0 z-20 flex items-center justify-center bg-black/60 p-4"
      data-testid="editor-gone">
      <div role="alert" class="alert alert-vertical max-w-sm text-center">
        <PhPlugsDuotone class="size-8" />
        <div>
          <h3 class="font-bold">The editor isn't open any more</h3>
          <p class="text-sm opacity-70">
            Open {projectName} in the editor again to carry on, or close this window.
          </p>
        </div>
        <button class="btn btn-sm" onclick={() => window.close()}>
          <PhXDuotone /> Close
        </button>
      </div>
    </div>
  {/if}
</div>
