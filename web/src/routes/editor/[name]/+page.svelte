<script lang="ts">
  import type { ClipModalTarget } from "#lib/components/sequence/ClipModal.svelte";
  import type { Tool } from "#lib/components/sequence/Timeline.svelte";
  import type { Clip } from "#lib/sequenceProject.js";

  import PhArrowLeftDuotone from "~icons/ph/arrow-left-duotone";
  import PhArrowSquareInDuotone from "~icons/ph/arrow-square-in-duotone";
  import PhArrowSquareOutDuotone from "~icons/ph/arrow-square-out-duotone";

  import { Canvas } from "@threlte/core";
  import { onMount } from "svelte";

  import { loadAudio } from "#lib/api.js";
  import { guardLeaving } from "#lib/ask.svelte.js";
  import { chapters, frameDifference, LOOP_JUMP } from "#lib/chapters.js";
  import Panel from "#lib/components/Panel.svelte";
  import CameraSelect from "#lib/components/sequence/CameraSelect.svelte";
  import ClipModal from "#lib/components/sequence/ClipModal.svelte";
  import ProjectBar from "#lib/components/sequence/ProjectBar.svelte";
  import Timeline from "#lib/components/sequence/Timeline.svelte";
  import TimelineTools from "#lib/components/sequence/TimelineTools.svelte";
  import VirtualDisplay from "#lib/components/VirtualDisplay.svelte";
  import { EditorDocument } from "#lib/editorDocument.svelte.js";
  import { EditorSelection } from "#lib/editorSelection.svelte.js";
  import { Transport } from "#lib/editorTransport.svelte.js";
  import { PopoutLink } from "#lib/popoutLink.svelte.js";
  import * as prefs from "#lib/prefs.svelte.js";
  import { MIN_PREVIEW_PX, PreviewSize } from "#lib/previewSize.svelte.js";
  import { ProjectPreview } from "#lib/projectPreview.svelte.js";
  import { historyKey, isPlayKey, isTyping } from "#lib/shortcuts.js";
  import { createPreviewChannel } from "#lib/stores.js";
  import { newId } from "#lib/utils.js";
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

  guardLeaving(() => doc.dirty, "Leave without saving your changes to the sequence?");

  // The same preview as the pop-out shows
  const shown = new ProjectPreview(
    () => doc.project,
    () => transport.currentFrame,
  );
  const index = $derived(shown.index);
  let mediaFiles: string[] = $state([]);

  let sceneRef: ReturnType<typeof VirtualDisplay> | undefined = $state();
  $effect(() => {
    if (sceneRef && shown.scene) sceneRef.restoreCamera(shown.scene);
  });

  onMount(async () => {
    await Promise.all([
      doc.load().then((loaded) => {
        // A pop-out opened already would otherwise wait for the playhead to move
        if (loaded) syncPopout();
      }),
      shown.load(),
      loadAudio().then((a) => {
        if (a) mediaFiles = a.map((m) => m.name);
      }),
    ]);
  });

  // Groups are edited on the layout page, in another tab, so pick up changes from there
  function reloadLayout() {
    if (document.visibilityState === "visible") void shown.reloadLayout();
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
    const project = doc.project;
    if (!project || !index) return [];
    const at = (frame: number) => shown.colorsAt(frame);
    return chapters(project)
      .filter((c) => c.markerId && c.end - c.start > 1)
      .filter((c) => frameDifference(at(c.start), at(c.end - 1)) > LOOP_JUMP)
      .map((c) => c.markerId!);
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
        <PhArrowLeftDuotone />
        Sequence Editor
      </a>
      <span class="opacity-50">/</span>
      <h1 class="truncate text-xl font-semibold">{projectName}</h1>
      {#if doc.dirty}
        <span class="badge badge-warning badge-sm shrink-0">Not saved</span>
      {/if}
    </div>

    {#if doc.project && index}
      <ProjectBar {doc} {transport} {popout} {index} scenesByName={shown.scenesByName} />
    {/if}
  </div>

  {#if doc.project && index}
    <ClipModal
      target={clipModalTarget}
      layer={clipModalLayer}
      {index}
      scenes={shown.scenes}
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
          <CameraSelect scenes={shown.scenes} bind:value={shown.sceneName} />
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
            <VirtualDisplay
              {index}
              colors={shown.colors}
              meshes={shown.meshes}
              bind:this={sceneRef} />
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
    <p class="text-base-content/70">Loading project…</p>
  {/if}
</div>
