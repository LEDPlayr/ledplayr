<script lang="ts">
  import type { AudioEnvelope } from "#lib/audioEnvelope.js";
  import type { Layout, Mesh, Scene } from "#lib/client/index.js";
  import type { ClipModalTarget } from "#lib/components/sequence/ClipModal.svelte";
  import type { Tool } from "#lib/components/sequence/Timeline.svelte";
  import type { Clip } from "#lib/sequenceProject.js";

  import PhArrowLeft from "~icons/ph/arrow-left";
  import PhArrowSquareInDuotone from "~icons/ph/arrow-square-in-duotone";
  import PhArrowSquareOutDuotone from "~icons/ph/arrow-square-out-duotone";

  import { Canvas } from "@threlte/core";
  import { onMount, untrack } from "svelte";

  import { emptyAudioEnvelope, loadProjectAudioEnvelope } from "#lib/audioEnvelope.js";
  import { chapters, frameDifference, LOOP_JUMP } from "#lib/chapters.js";
  import { listMedia, listMeshes, listScenes } from "#lib/client/index.js";
  import Panel from "#lib/components/Panel.svelte";
  import ClipModal from "#lib/components/sequence/ClipModal.svelte";
  import ProjectBar from "#lib/components/sequence/ProjectBar.svelte";
  import Timeline from "#lib/components/sequence/Timeline.svelte";
  import TimelineTools from "#lib/components/sequence/TimelineTools.svelte";
  import VirtualDisplay from "#lib/components/VirtualDisplay.svelte";
  import { EditorDocument } from "#lib/editorDocument.svelte.js";
  import { EditorSelection } from "#lib/editorSelection.svelte.js";
  import { Transport } from "#lib/editorTransport.svelte.js";
  import { importedFrames } from "#lib/importedFrames.js";
  import { indexLayout, loadLayout } from "#lib/layout.js";
  import { picturesLoaded } from "#lib/pictureEffect.js";
  import { PopoutLink } from "#lib/popoutLink.svelte.js";
  import * as prefs from "#lib/prefs.svelte.js";
  import { loadPreviewData } from "#lib/previewLoaders.svelte.js";
  import { MIN_PREVIEW_PX, PreviewSize } from "#lib/previewSize.svelte.js";
  import { composite } from "#lib/sequenceCompositor.js";
  import { totalFrames } from "#lib/sequenceProject.js";
  import { historyKey, isPlayKey, isTyping } from "#lib/shortcuts.js";
  import { createPreviewChannel, patterns } from "#lib/stores.js";
  import { newId, notify } from "#lib/utils.js";
  import { beforeNavigate } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";

  const projectName = page.params.name ?? "";

  const doc = new EditorDocument(projectName);
  // While a clip is being dragged or resized, which is one change when it's let go
  let timelineBusy = $state(false);
  $effect(() => doc.recordChanges(timelineBusy));

  // The playhead goes to any pop-out windows for this project
  const channel = createPreviewChannel(projectName);
  const syncPopout = () =>
    channel.post({ playing: transport.playing, frame: transport.currentFrame });
  const transport = new Transport(() => doc.project, syncPopout);
  onMount(() => () => transport.destroy());
  $effect(() => {
    if (transport.audio) return transport.watchEnds(transport.audio);
  });

  const popout = new PopoutLink(
    projectName,
    resolve("/editor/[name]/popout", { name: projectName }),
    syncPopout,
  );
  onMount(() => popout.start());
  $effect(() => {
    if (popout.poppedOut && doc.project) popout.sendProject($state.snapshot(doc.project));
  });

  const selection = new EditorSelection({
    get project() {
      return doc.project;
    },
    get currentFrame() {
      return transport.currentFrame;
    },
    commit: doc.commit,
  });
  onMount(selection.reloadClipBoard);

  const preview = new PreviewSize();
  let innerWidth = $state(typeof window === "undefined" ? 1280 : window.innerWidth);
  // Tailwind's lg, where the editor fills the window
  const isLarge = $derived(innerWidth >= 1024);

  let timeline: ReturnType<typeof Timeline> | undefined = $state();
  // Timeline view preferences - not persisted to the project document.
  let tool: Tool = $state("select");
  let pxPerFrame = $state(4);

  function onkeydown(e: KeyboardEvent) {
    // A dialog's changes aren't in the project until it's saved
    if (!doc.history || document.querySelector("dialog[open]")) return;
    if (isPlayKey(e)) {
      // Not clicking a button that has the focus, or scrolling the page
      e.preventDefault();
      transport.togglePlaying();
      return;
    }
    if (isTyping(e)) return;
    const action = historyKey(e);
    if (action) {
      if (action === "undo") doc.undo();
      else if (action === "redo") doc.redo();
      else void doc.save();
      e.preventDefault();
      return;
    }

    const ctrl = e.ctrlKey || e.metaKey;
    const plain = !ctrl && !e.altKey;
    const key = e.key.toLowerCase();
    // Keys a focused button or link uses itself, and copying text that's selected
    const onControl = e.target instanceof Element && e.target.closest("button, a, summary");
    const copyingText = !!window.getSelection()?.toString();
    const any = selection.ids.length > 0;
    if (ctrl && key === "c" && any && !copyingText) selection.copy();
    else if (ctrl && key === "v" && selection.clipBoard) selection.paste();
    else if (ctrl && key === "d" && any) selection.duplicate();
    else if (!ctrl && (key === "delete" || key === "backspace") && any) selection.delete();
    else if (!ctrl && key === "enter" && selection.ids.length === 1 && !onControl)
      openSelection();
    else if (key === "escape" && any) selection.select([]);
    else if (plain && key === "[" && any) selection.align("start");
    else if (plain && key === "]" && any) selection.align("end");
    else if (plain && key === "v") tool = "select";
    else if (plain && key === "h") tool = "pan";
    else if (plain && key === "m") timeline?.addMarker();
    else return;
    e.preventDefault();
  }

  beforeNavigate((navigation) => {
    if (!doc.dirty) return;
    // The browser asks for itself when leaving the app completely
    if (
      navigation.willUnload ||
      !confirm("Leave without saving your changes to the sequence?")
    ) {
      navigation.cancel();
    }
  });

  let layout: Layout | undefined = $state.raw();
  const index = $derived(layout && indexLayout(layout));
  let meshes: Mesh[] = $state([]);
  let scenes: Scene[] = $state([]);
  let mediaFiles: string[] = $state([]);

  let selectedSceneName = $state("");
  let sceneRef: ReturnType<typeof VirtualDisplay> | undefined = $state();

  const scenesByName = $derived(
    Object.fromEntries(scenes.map((s) => [s.name, s])) as Record<string, Scene>,
  );
  const selectedScene = $derived(
    selectedSceneName ? scenesByName[selectedSceneName] : undefined,
  );
  $effect(() => {
    if (sceneRef && selectedScene) sceneRef.restoreCamera(selectedScene);
  });

  // The audio-reactive effects read how loud the audio is on each frame from here, worked
  // out when the audio clips or the frame rate change, rather than on every edit. Gaps
  // between clips are silent.
  let audioEnvelope: AudioEnvelope = $state(emptyAudioEnvelope(1));
  const audioKey = $derived(
    doc.project &&
      JSON.stringify([
        doc.project.step_time_ms,
        doc.project.audio_clips.map((c) => [
          c.file,
          c.start_frame,
          c.length_frames,
          c.source_offset_seconds,
        ]),
      ]),
  );
  $effect(() => {
    void audioKey;
    const project = untrack(() => doc.project && $state.snapshot(doc.project));
    if (!project || project.audio_clips.length === 0) {
      audioEnvelope = emptyAudioEnvelope(project ? totalFrames(project) : 1);
      return;
    }
    const frames = totalFrames(project);
    loadProjectAudioEnvelope(project.audio_clips, project.step_time_ms, frames)
      .then((env) => (audioEnvelope = env))
      .catch((err) => {
        notify(`Failed to analyze audio: ${err}`, "error");
        audioEnvelope = emptyAudioEnvelope(frames);
      });
  });

  loadPreviewData(
    () => doc.project,
    () => index,
  );

  onMount(async () => {
    await Promise.all([
      doc.load().then((loaded) => {
        // A pop-out opened already would otherwise wait for the playhead to move
        if (loaded) syncPopout();
      }),
      loadLayout().then((l) => {
        layout = l;
      }),
      loadMeshes(),
      loadScenes(),
      loadMedia(),
    ]);
  });

  const loadMeshes = async () => {
    const { data, error } = await listMeshes();
    if (data) meshes = data;
    if (error) notify(`${error.error}`, "error");
  };

  const loadScenes = async () => {
    const { data, error } = await listScenes();
    if (data) scenes = data;
    if (error) notify(`${error.error}`, "error");
  };

  const loadMedia = async () => {
    const { data, error } = await listMedia();
    if (data) mediaFiles = data.map((m) => m.name);
    if (error) notify(`${error.error}`, "error");
  };

  // Groups are edited on the layout page, in another tab, so pick up changes from there
  async function reloadLayout() {
    if (document.visibilityState !== "visible" || !layout) return;
    const latest = await loadLayout();
    if (latest && latest.revision !== layout.revision) layout = latest;
  }

  let clipModalTarget: ClipModalTarget | undefined = $state();
  const clipModalLayer = $derived(
    doc.project?.layers.find((l) => l.id === clipModalTarget?.layerId),
  );

  function openSelection() {
    const id = selection.ids[0];
    if (selection.isPhrase(id)) {
      timeline?.openPhrase(id);
      return;
    }
    const layer = doc.project?.layers.find((l) => l.clips.some((c) => c.id === id));
    const clip = layer?.clips.find((c) => c.id === id);
    if (layer && clip) clipModalTarget = { layerId: layer.id, clip };
  }

  function saveClip(clipData: Omit<Clip, "id">) {
    const layer = clipModalLayer;
    if (!layer || !clipModalTarget) return;
    const existingId = clipModalTarget.clip?.id;
    if (existingId) {
      const existing = layer.clips.find((c) => c.id === existingId);
      if (existing) Object.assign(existing, clipData);
    } else {
      const id = newId();
      layer.clips.push({ id, ...clipData });
      selection.selectedIds = [id];
      selection.activeLayerId = layer.id;
    }
    clipModalTarget = undefined;
    doc.commit();
  }

  function deleteClip() {
    const layer = clipModalLayer;
    const clipId = clipModalTarget?.clip?.id;
    if (!layer || !clipId) return;
    layer.clips = layer.clips.filter((c) => c.id !== clipId);
    clipModalTarget = undefined;
    doc.commit();
  }

  // Chapters whose last frame doesn't look like their first, which would jump if they
  // repeat. Every chapter's checked, so changing one to repeat warns straight away.
  const loopJumps = $derived.by(() => {
    void $importedFrames;
    void $picturesLoaded;
    const project = doc.project;
    if (!project || !index) return [];
    const at = (frame: number) =>
      composite(project, index, scenesByName, $patterns, frame, audioEnvelope);
    return chapters(project)
      .filter((c) => c.markerId && c.end - c.start > 1)
      .filter((c) => frameDifference(at(c.start), at(c.end - 1)) > LOOP_JUMP)
      .map((c) => c.markerId!);
  });

  const colors = $derived.by(() => {
    // Imported frames arrive a few at a time
    void $importedFrames;
    void $picturesLoaded;
    const project = doc.project;
    return project && index
      ? composite(
          project,
          index,
          scenesByName,
          $patterns,
          transport.currentFrame,
          audioEnvelope,
        )
      : [];
  });
</script>

<!-- Clips copied in another tab can be pasted here -->
<svelte:window
  {onkeydown}
  bind:innerHeight={preview.windowHeight}
  bind:innerWidth
  onstorage={selection.reloadClipBoard} />

<svelte:document onvisibilitychange={reloadLayout} />

<svelte:head>
  <title>LEDPlayr: Sequence Editor - {projectName}</title>
</svelte:head>

<!-- On a big enough screen the editor fills the window, and only the timeline scrolls -->
<div class="flex grow flex-col gap-3 p-5 lg:h-dvh lg:overflow-hidden">
  <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
    <div class="flex min-w-0 items-center gap-2">
      <a
        href={resolve("/editor")}
        class="text-base-content/60 hover:text-primary flex shrink-0 items-center gap-1 text-sm">
        <PhArrowLeft />
        Sequence Editor
      </a>
      <span class="opacity-50">/</span>
      <h1 class="truncate text-xl font-semibold">{projectName}</h1>
      {#if doc.dirty}
        <span class="badge badge-warning badge-sm shrink-0">Not saved</span>
      {/if}
    </div>

    {#if doc.project && index}
      <ProjectBar {doc} {transport} {popout} {index} {scenesByName} />
    {/if}
  </div>

  {#if doc.project && index}
    <ClipModal
      target={clipModalTarget}
      layer={clipModalLayer}
      {index}
      {scenes}
      currentFrame={transport.currentFrame}
      stepTimeMs={doc.project.step_time_ms}
      projectName={doc.project.name}
      lyrics={doc.project.lyrics}
      onSave={saveClip}
      onDelete={deleteClip}
      onClose={() => {
        clipModalTarget = undefined;
      }} />

    <!-- `src`/`currentTime` are owned imperatively by the audio-sync effect
         above (it needs to decide whether swapping clips warrants a reload),
         so this element deliberately has no reactive `src` attribute. -->
    <audio bind:this={transport.audio}></audio>

    <Panel title="Preview" class="shrink-0">
      {#snippet headerRight()}
        {#if !popout.poppedOut}
          <label class="select select-sm">
            <span class="label">Camera</span>
            <select bind:value={selectedSceneName}>
              <option value="">Default view</option>
              {#each scenes as s (s.name)}
                <option value={s.name}>{s.name}</option>
              {/each}
            </select>
          </label>
        {/if}
      {/snippet}
      {#if popout.poppedOut}
        <div
          class="flex flex-wrap items-center justify-between gap-2 text-sm"
          data-testid="preview-popped-out">
          <span class="opacity-70">The preview is in its own window.</span>
          <div class="flex gap-2">
            <button class="btn btn-sm" onclick={popout.popOut}>
              <PhArrowSquareOutDuotone /> Show it
            </button>
            <button class="btn btn-sm" onclick={popout.bringBack}>
              <PhArrowSquareInDuotone /> Bring it back
            </button>
          </div>
        </div>
      {:else}
        <div
          class="w-full overflow-hidden rounded-lg bg-neutral-900 max-lg:h-[45vh] max-lg:min-h-60"
          style:height={isLarge ? `${preview.height}px` : undefined}
          data-testid="preview">
          <Canvas>
            <VirtualDisplay {index} {colors} {meshes} bind:this={sceneRef} />
          </Canvas>
        </div>
      {/if}
    </Panel>

    {#if !popout.poppedOut}
      <!-- Dragged to share the window between the preview and the timeline -->
      <!-- A focusable separator can be moved, though Svelte counts it as static -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div
        class="group -my-2 flex h-3 shrink-0 cursor-row-resize touch-none items-center justify-center max-lg:hidden"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Preview size"
        aria-valuenow={preview.height}
        aria-valuemin={MIN_PREVIEW_PX}
        tabindex="0"
        onpointerdown={preview.start}
        onpointermove={preview.move}
        onpointerup={preview.end}
        onpointercancel={preview.end}
        onkeydown={preview.nudge}>
        <div
          class="bg-base-content/20 group-hover:bg-primary group-focus-visible:bg-primary h-1 w-16 rounded-full">
        </div>
      </div>
    {/if}

    {#snippet timelineTools()}
      <TimelineTools {doc} {selection} onOpen={openSelection} bind:tool bind:pxPerFrame />
    {/snippet}
    <Panel
      title="Timeline"
      headerRight={timelineTools}
      class="flex flex-col max-lg:h-[75dvh] lg:min-h-0 lg:grow"
      bodyClass="min-h-0 grow">
      <Timeline
        bind:project={doc.project}
        bind:busy={timelineBusy}
        {loopJumps}
        layout={index.layout}
        {mediaFiles}
        currentFrame={transport.currentFrame}
        {pxPerFrame}
        snap={prefs.snap.value}
        units={prefs.rulerUnits.value}
        onSeek={transport.seek}
        onRequestAddClip={(layerId) => (clipModalTarget = { layerId, clip: undefined })}
        onSelectClip={selection.selectClip}
        onOpenClip={(layerId, clip) => (clipModalTarget = { layerId, clip })}
        onPickLayer={selection.pickLayer}
        onPlaced={selection.select}
        onSelect={selection.select}
        onSelectPhrase={selection.selectPhrase}
        onPickTrack={selection.pickTrack}
        activeTrackId={selection.activeTrackId}
        bind:this={timeline}
        {tool}
        selectedIds={selection.ids}
        activeLayerId={selection.activeLayerId} />
    </Panel>
  {:else}
    <p class="text-gray-500">Loading project...</p>
  {/if}
</div>
