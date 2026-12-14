<script lang="ts" module>
  export type { Tool } from "#lib/timelinePointer.svelte.js";
</script>

<script lang="ts">
  import type { Layout } from "#lib/client/index.js";
  import type { Dictionary, LyricsTrack, Phrase, Timed } from "#lib/lipSync.js";
  import type { AudioClip, Clip, LayerTarget, SequenceProject } from "#lib/sequenceProject.js";
  import type { RulerUnits } from "#lib/timecode.js";
  import type { Tool } from "#lib/timelinePointer.svelte.js";

  import PhFlagDuotone from "~icons/ph/flag-duotone";
  import PhGearDuotone from "~icons/ph/gear-duotone";
  import PhMicrophoneStageDuotone from "~icons/ph/microphone-stage-duotone";
  import PhPlusDuotone from "~icons/ph/plus-duotone";
  import PhTrashDuotone from "~icons/ph/trash-duotone";
  import PhUploadSimpleDuotone from "~icons/ph/upload-simple-duotone";

  import { duplicateLayer } from "#lib/groupEdit.js";
  import { loadDictionary, phraseAt, respell } from "#lib/lipSync.js";
  import { importLyrics } from "#lib/lyricsImport.js";
  import { totalFrames as computeTotalFrames, effectName } from "#lib/sequenceProject.js";
  import { formatTime, rulerMarks } from "#lib/timecode.js";
  import { ROW_HEIGHT_PX, RULER_PX, TimelinePointer } from "#lib/timelinePointer.svelte.js";
  import { newId, notify } from "#lib/utils.js";
  import AudioClipModal from "./AudioClipModal.svelte";
  import AudioWaveform from "./AudioWaveform.svelte";
  import LayerLabel from "./LayerLabel.svelte";
  import LyricsLane, { LYRICS_ROW_HEIGHT_PX } from "./LyricsLane.svelte";
  import MarkerLane, { MARKERS_PX } from "./MarkerLane.svelte";
  import PhraseModal from "./PhraseModal.svelte";
  import WordModal from "./WordModal.svelte";

  /**
   * The sequence editor's whole layer stack, flat and project-wide (no
   * `Track` grouping - see the Submodels plan): one row per layer, each
   * with its own inline target picker, reorderable directly against every
   * other layer regardless of what it targets. This replaces the old
   * `TrackPanel` (pick-a-target-then-manage-its-layers) entirely.
   */
  interface Props {
    project: SequenceProject;
    layout: Layout;
    mediaFiles: string[];
    currentFrame: number;
    onSeek: (frame: number) => void;
    onRequestAddClip: (layerId: string) => void;
    /** A click on a clip. With `add`, it's added to or taken from the selection. */
    onSelectClip: (layerId: string, clip: Clip, add: boolean) => void;
    /** A double click on a clip, to edit it */
    onOpenClip: (layerId: string, clip: Clip) => void;
    /** A click on an empty part of a layer */
    onPickLayer: (layerId: string) => void;
    /** Clips were dragged to another layer, or copied, and these are where they went */
    onPlaced?: (ids: string[]) => void;
    /** The clips that are selected */
    selectedIds?: string[];
    /** Where pasted clips go */
    activeLayerId?: string;
    pxPerFrame?: number;
    snap?: boolean;
    /** What the ruler counts in */
    units?: RulerUnits;
    /** Set while a clip is being dragged or resized */
    busy?: boolean;
    /** What dragging on the lanes does: selects clips, or moves the view about */
    tool?: Tool;
    /** Clips were selected by drawing a box over them */
    onSelect?: (ids: string[]) => void;
    /** A click on a phrase. With `add`, it's added to or taken from the selection. */
    onSelectPhrase?: (trackId: string, phraseId: string, add: boolean) => void;
    /** A click on an empty part of a lyrics track */
    onPickTrack?: (trackId: string) => void;
    /** Where pasted phrases go */
    activeTrackId?: string;
    /** Markers whose chapters' ends don't lead back into their starts */
    loopJumps?: string[];
  }
  let {
    project = $bindable(),
    layout,
    mediaFiles,
    currentFrame,
    onSeek,
    onRequestAddClip,
    onSelectClip,
    onOpenClip,
    onPickLayer,
    onPlaced = () => {},
    selectedIds = [],
    activeLayerId,
    pxPerFrame = 4,
    snap = false,
    units = "frames",
    busy = $bindable(false),
    tool = "select",
    onSelect = () => {},
    onSelectPhrase = () => {},
    onPickTrack = () => {},
    activeTrackId,
    loopJumps = [],
  }: Props = $props();

  function addLayer() {
    const target: LayerTarget = { type: "model", model_id: layout.models[0]?.id ?? "" };
    project.layers = [
      ...project.layers,
      { id: newId(), target, blend_mode: "normal", opacity: 100, clips: [] },
    ];
  }

  function copyLayer(layerId: string) {
    const id = duplicateLayer(project, layerId);
    if (id) onPickLayer(id);
  }

  function removeLayer(layerId: string) {
    project.layers = project.layers.filter((l) => l.id !== layerId);
  }

  function moveLayer(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= project.layers.length) return;
    const layers = [...project.layers];
    [layers[index], layers[target]] = [layers[target], layers[index]];
    project.layers = layers;
  }

  /** The frame under the pointer, while it's over the timeline */
  let hoverFrame: number | undefined = $state();
  function trackHover(event: PointerEvent) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    hoverFrame = Math.max(0, Math.round((event.clientX - rect.left) / pxPerFrame));
  }

  function handleSeek(event: MouseEvent) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = event.clientX - rect.left;
    onSeek(Math.max(0, Math.round(x / pxPerFrame)));
  }

  // The timeline scrolls by itself, inside `scroller`, with the layer names held on the
  // left and the ruler held at the top
  let scroller: HTMLElement | undefined = $state();
  let labelsEl: HTMLElement | undefined = $state();
  let lanesEl: HTMLElement | undefined = $state();
  /** The ruler and the markers, held at the top */
  const HEADER_PX = RULER_PX + MARKERS_PX;

  const pointer = new TimelinePointer({
    get project() {
      return project;
    },
    get pxPerFrame() {
      return pxPerFrame;
    },
    get snap() {
      return snap;
    },
    get units() {
      return units;
    },
    get tool() {
      return tool;
    },
    get selectedIds() {
      return selectedIds;
    },
    headerPx: HEADER_PX,
    lyricsRowPx: LYRICS_ROW_HEIGHT_PX,
    get scroller() {
      return scroller;
    },
    get labels() {
      return labelsEl;
    },
    get lanes() {
      return lanesEl;
    },
    onSelect: (ids) => onSelect(ids),
    onSelectClip: (layerId, clip, add) => onSelectClip(layerId, clip, add),
    onPlaced: (ids) => onPlaced(ids),
    onOpenAudio: (clip) => (audioModal = { clip }),
  });

  let markerBusy = $state(false);

  /** A marker at the playhead, starting a chapter there, unless there's one already */
  export function addMarker() {
    const markers = project.markers ?? [];
    if (markers.some((m) => m.frame === currentFrame)) {
      notify("There's already a marker at the playhead", "warning");
      return;
    }
    project.markers = [
      ...markers,
      {
        id: newId(),
        name: `Chapter ${markers.length + 1}`,
        frame: currentFrame,
        repeat: false,
      },
    ];
  }

  $effect(() => {
    busy = pointer.busy || markerBusy;
  });

  /** The audio clip being added or changed, if any */
  let audioModal: { clip: AudioClip | undefined } | undefined = $state();
  const audioEnd = $derived(
    project.audio_clips.reduce((max, c) => Math.max(max, c.start_frame + c.length_frames), 0),
  );

  function saveAudioClip(data: Omit<AudioClip, "id">) {
    const editing = audioModal?.clip;
    if (editing) {
      project.audio_clips = project.audio_clips.map((c) =>
        c.id === editing.id ? { ...c, ...data } : c,
      );
    } else {
      project.audio_clips = [...project.audio_clips, { id: newId(), ...data }];
    }
    audioModal = undefined;
  }

  function removeAudioClip(clipId: string) {
    project.audio_clips = project.audio_clips.filter((c) => c.id !== clipId);
  }

  // --- lyrics: see docs/internals/LipSync.md ---

  /** The pronouncing dictionary, loaded once there are lyrics to edit */
  let dictionary: Dictionary | undefined = $state();

  async function useDictionary(): Promise<Dictionary | undefined> {
    try {
      dictionary ??= await loadDictionary();
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), "error", 8000);
    }
    return dictionary;
  }

  $effect(() => {
    if (project.lyrics.length > 0 && !dictionary) void useDictionary();
  });

  function addLyrics() {
    const name = `Singer ${project.lyrics.length + 1}`;
    project.lyrics = [...project.lyrics, { id: newId(), name, phrases: [], spellings: {} }];
  }

  function removeLyrics(id: string) {
    project.lyrics = project.lyrics.filter((t) => t.id !== id);
  }

  /** Lyrics from an xLights sequence or timing file */
  async function importLyricsFrom(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const words = await useDictionary();
    if (!words) return;
    const found = importLyrics(await file.text(), project.step_time_ms, words);
    if (found.length === 0) {
      notify(
        `There are no lyrics in ${file.name}. xLights keeps them in a timing track with rows for phrases and words.`,
        "warning",
        8000,
      );
      return;
    }
    project.lyrics = [...project.lyrics, ...found];
    notify(`Imported ${found.map((t) => t.name).join(", ")}`, "success");
  }

  /** The phrase being added or changed, if any */
  let phraseModal: { track: LyricsTrack; phrase: Phrase | undefined } | undefined = $state();
  /** The word whose shapes are being looked at, if any */
  let wordModal: { track: LyricsTrack; word: string } | undefined = $state();

  /** A new phrase goes at the playhead, for up to two seconds */
  function newPhraseSpan(track: LyricsTrack): Timed {
    const start = currentFrame;
    const next = Math.min(
      Infinity,
      ...track.phrases.map((p) => p.start_frame).filter((f) => f > start),
    );
    const twoSeconds = Math.round(2000 / project.step_time_ms);
    return {
      start_frame: start,
      length_frames: Math.max(1, Math.min(twoSeconds, next - start)),
    };
  }

  async function savePhrase(text: string, span: Timed) {
    const modal = phraseModal;
    const words = await useDictionary();
    if (!modal || !words) return;
    const { track, phrase } = modal;
    const made = phraseAt(text, span, words, track.spellings, phrase?.id);
    const kept = track.phrases.filter((p) => p.id !== made.id);
    track.phrases = [...kept, made].sort((a, b) => a.start_frame - b.start_frame);
    phraseModal = undefined;
  }

  /** Opens a phrase to change it, as Enter does for the one selected */
  export function openPhrase(id: string) {
    for (const track of project.lyrics) {
      const phrase = track.phrases.find((p) => p.id === id);
      if (phrase) phraseModal = { track, phrase };
    }
  }

  function deletePhrase() {
    const modal = phraseModal;
    if (modal?.phrase) {
      const id = modal.phrase.id;
      modal.track.phrases = modal.track.phrases.filter((p) => p.id !== id);
    }
    phraseModal = undefined;
  }

  const total = $derived(computeTotalFrames(project));

  const marks = $derived(rulerMarks(total, pxPerFrame, project.step_time_ms, units));

  const timelineWidth = $derived(total * pxPerFrame);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={scroller}
  class="h-full overflow-auto overscroll-contain"
  class:cursor-grabbing={!!pointer.panning}
  data-testid="timeline-scroller"
  onpointerdowncapture={pointer.startPan}
  onpointermove={pointer.pan}
  onpointerup={pointer.endPan}
  onpointercancel={pointer.endPan}
  onmousedown={(e) => {
    // Not the browser's own scrolling, or pasting on Linux
    if (e.button === 1) e.preventDefault();
  }}
  onpointermovecapture={pointer.watchDrag}
  onpointerupcapture={pointer.stopWatching}
  onpointercancelcapture={pointer.stopWatching}>
  <div class="flex w-max min-w-full">
    <!-- Held at the left as the lanes scroll. Narrower on phones, so there's room for them. -->
    <div
      bind:this={labelsEl}
      class="bg-base-100 border-base-300 sticky left-0 z-40 w-36 shrink-0 border-r sm:w-80">
      <div class="bg-base-100 border-base-300 sticky top-0 z-10 h-6 border-b"></div>
      <div
        class="bg-base-100 border-base-300 sticky top-6 z-10 flex items-center gap-1 border-b px-2 text-xs"
        style="height: {MARKERS_PX}px;">
        <PhFlagDuotone class="shrink-0 opacity-60" />
        <span class="grow truncate font-semibold">Markers</span>
        <button
          class="btn btn-ghost btn-xs"
          aria-label="Add marker"
          title="Add a marker at the playhead (M), starting a chapter there"
          onclick={addMarker}>
          <PhPlusDuotone />
        </button>
      </div>

      <div
        class="bg-base-200 border-base-300 flex items-center gap-1 border-b px-2 text-xs"
        style="height: {ROW_HEIGHT_PX}px;">
        <span class="grow truncate font-semibold">Audio</span>
        <button
          class="btn btn-ghost btn-xs"
          aria-label="Add audio clip"
          title={mediaFiles.length === 0
            ? "Upload some audio on the Audio page first"
            : "Add audio clip"}
          disabled={mediaFiles.length === 0}
          onclick={() => (audioModal = { clip: undefined })}>
          <PhPlusDuotone />
        </button>
      </div>

      {#each project.lyrics as track, index (track.id)}
        <div
          class="bg-base-200/50 border-base-300 flex items-center gap-1 border-b px-2 text-xs"
          style="height: {LYRICS_ROW_HEIGHT_PX}px;">
          <PhMicrophoneStageDuotone class="shrink-0 opacity-60" />
          <span class="grow truncate font-semibold" title={track.name}>{track.name}</span>
          <button
            popovertarget="lyrics-popover-{track.id}"
            style="anchor-name:--lyrics-anchor-{track.id}"
            class="btn btn-ghost btn-xs"
            aria-label="Edit {track.name}">
            <PhGearDuotone />
          </button>
          <button
            class="btn btn-ghost btn-xs"
            aria-label="Add phrase to {track.name}"
            onclick={() => (phraseModal = { track, phrase: undefined })}>
            <PhPlusDuotone />
          </button>
        </div>
        <!-- Like the layer popover below: no display utilities on the popover itself -->
        <div
          popover
          id="lyrics-popover-{track.id}"
          class="dropdown rounded-box bg-base-100 border-base-300 w-72 max-w-[calc(100vw-1rem)] border p-3 text-sm shadow-sm"
          style="position-anchor:--lyrics-anchor-{track.id};">
          <div class="flex flex-col gap-2">
            <label class="input input-sm w-full">
              <span class="label">Name</span>
              <input type="text" bind:value={project.lyrics[index].name} />
            </label>
            <p class="text-xs opacity-70">
              Drag a phrase to move it, or its ends to change how long it is. Drag the lines
              between words to fit them to the singing. Click a word to see how it's sung.
            </p>
            <button
              class="btn btn-sm btn-error btn-soft"
              onclick={() => {
                if (confirm(`Remove ${track.name}, and all its words?`)) removeLyrics(track.id);
              }}>
              <PhTrashDuotone /> Remove
            </button>
          </div>
        </div>
      {/each}

      {#each project.layers as layer, index (layer.id)}
        <LayerLabel
          bind:layer={project.layers[index]}
          {index}
          count={project.layers.length}
          {layout}
          active={layer.id === activeLayerId}
          onAddClip={() => onRequestAddClip(layer.id)}
          onMove={(direction) => moveLayer(index, direction)}
          onRemove={() => removeLayer(layer.id)}
          onDuplicate={() => copyLayer(layer.id)} />
      {/each}
      <button class="btn btn-sm mt-1 w-full" onclick={addLayer}>
        <PhPlusDuotone />
        Add Layer
      </button>
      <div class="mt-1 grid gap-1 sm:grid-cols-2">
        <button class="btn btn-sm" onclick={addLyrics}>
          <PhMicrophoneStageDuotone />
          Add Lyrics
        </button>
        <label
          class="btn btn-sm"
          title="From an xLights sequence (.xsq) or timing file (.xtiming)">
          <PhUploadSimpleDuotone />
          Import Lyrics
          <input
            type="file"
            accept=".xsq,.xtiming"
            class="hidden"
            aria-label="Import lyrics"
            onchange={(e) => importLyricsFrom(e.currentTarget)} />
        </label>
      </div>
    </div>
    <div class="grow">
      <!-- Nothing on the lanes is text to select: Shift-clicking clips would select their
           names, and dragging them would drag that text instead of the clips -->
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div
        bind:this={lanesEl}
        style="width: {timelineWidth}px;"
        class="relative select-none {tool === 'pan' ? 'cursor-grab' : 'cursor-pointer'}"
        onclick={handleSeek}
        onclickcapture={pointer.swallowClick}
        ondblclickcapture={(e) => tool === "pan" && e.stopPropagation()}
        onpointerdown={pointer.startBox}
        onpointerup={pointer.endBox}
        onpointercancel={pointer.endBox}
        onpointermove={(e) => {
          trackHover(e);
          pointer.moveBox(e);
        }}
        onpointerleave={() => (hoverFrame = undefined)}>
        <!-- Held at the top as the lanes scroll -->
        <div class="bg-base-100 border-base-300 sticky top-0 z-30 flex h-6 border-b text-xs">
          {#each marks as mark (mark.frame)}
            <div
              class="border-base-300 absolute top-0 h-full border-l pl-1 whitespace-nowrap"
              style="left: {mark.frame * pxPerFrame}px;">
              {mark.label}
            </div>
          {/each}
        </div>

        <MarkerLane
          bind:project
          bind:busy={markerBusy}
          {pxPerFrame}
          snapFrame={pointer.snapFrame}
          {onSeek}
          {loopJumps} />

        <!-- Where each chapter starts, down through the lanes -->
        {#each project.markers ?? [] as marker (marker.id)}
          <div
            class="border-accent/50 pointer-events-none absolute bottom-0 z-25 border-l"
            style="left: {marker.frame * pxPerFrame}px; top: {HEADER_PX}px;">
          </div>
        {/each}

        {#if hoverFrame !== undefined}
          <!-- Where the pointer is, in frames and time -->
          <div
            class="border-base-content/40 pointer-events-none absolute inset-y-0 z-35 border-l border-dashed"
            style="left: {hoverFrame * pxPerFrame}px;">
            <span
              class="bg-base-content text-base-100 absolute top-0 left-1 rounded-sm px-1 text-xs whitespace-nowrap">
              {hoverFrame} · {formatTime(hoverFrame, project.step_time_ms)}
            </span>
          </div>
        {/if}

        <div
          class="bg-base-200 border-base-300 relative border-b"
          style="height: {ROW_HEIGHT_PX}px;">
          {#each project.audio_clips as clip (clip.id)}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
            <div
              class="bg-secondary/70 text-secondary-content absolute top-0 h-full cursor-grab touch-none overflow-hidden rounded-sm px-1 text-xs whitespace-nowrap active:cursor-grabbing"
              style="left: {clip.start_frame * pxPerFrame}px; width: {clip.length_frames *
                pxPerFrame}px; "
              onclick={(e) => e.stopPropagation()}
              onpointerdown={(e) => pointer.startAudioDrag(e, clip)}
              onpointermove={pointer.onAudioDragMove}
              onpointerup={pointer.endAudioDrag}>
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <div
                class="absolute top-0 left-0 z-10 h-full w-1.5 cursor-ew-resize touch-none pointer-coarse:w-4"
                onclick={(e) => e.stopPropagation()}
                onpointerdown={(e) => pointer.startAudioResize(e, clip, "left")}
                onpointermove={pointer.onAudioResizeMove}
                onpointerup={pointer.endAudioResize}>
              </div>
              <AudioWaveform
                file={clip.file}
                sourceOffsetSeconds={clip.source_offset_seconds}
                lengthFrames={clip.length_frames}
                stepTimeMs={project.step_time_ms}
                widthPx={clip.length_frames * pxPerFrame}
                heightPx={ROW_HEIGHT_PX} />
              <span class="relative z-10">{clip.file}</span>
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <div
                class="absolute top-0 right-0 z-10 h-full w-1.5 cursor-ew-resize touch-none pointer-coarse:w-4"
                onclick={(e) => e.stopPropagation()}
                onpointerdown={(e) => pointer.startAudioResize(e, clip, "right")}
                onpointermove={pointer.onAudioResizeMove}
                onpointerup={pointer.endAudioResize}>
              </div>
            </div>
          {/each}
        </div>

        {#each project.lyrics as track, index (track.id)}
          <LyricsLane
            bind:track={project.lyrics[index]}
            {pxPerFrame}
            snapFrame={pointer.snapFrame}
            {dictionary}
            onEditPhrase={(phrase) => (phraseModal = { track: project.lyrics[index], phrase })}
            onSelectPhrase={(phrase, add) => onSelectPhrase(track.id, phrase.id, add)}
            onPick={() => onPickTrack(track.id)}
            {selectedIds}
            active={track.id === activeTrackId}
            onEditWord={async (phrase, i) => {
              if (await useDictionary()) {
                wordModal = { track: project.lyrics[index], word: phrase.words[i].text };
              }
            }} />
        {/each}

        {#each project.layers as layer (layer.id)}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div
            class="border-base-300 relative border-b"
            class:bg-base-100={layer.id !== activeLayerId}
            class:bg-base-200={layer.id === activeLayerId}
            style="height: {ROW_HEIGHT_PX}px;"
            onclick={() => onPickLayer(layer.id)}>
            {#each pointer.ghosts.filter((g) => g.layerId === layer.id) as ghost, i (i)}
              <div
                class="pointer-events-none absolute top-0 z-10 h-full rounded-sm border-2 border-dashed {pointer.ghostsFit
                  ? 'border-success bg-success/20'
                  : 'border-error bg-error/20'}"
                style="left: {ghost.start_frame * pxPerFrame}px; width: {ghost.length_frames *
                  pxPerFrame}px;">
              </div>
            {/each}
            {#each layer.clips as clip (clip.id)}
              {@const selected = selectedIds.includes(clip.id)}
              {@const leaving =
                pointer.dragging?.shifted &&
                !pointer.dragging.shifted.copy &&
                pointer.dragging.ids.includes(clip.id)}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <div
                class="text-primary-content absolute top-0 h-full cursor-grab touch-none overflow-hidden rounded-sm px-1 text-xs whitespace-nowrap active:cursor-grabbing {selected
                  ? 'bg-primary ring-accent ring-2 ring-inset'
                  : 'bg-primary/70'} {leaving ? 'opacity-40' : ''}"
                style="left: {clip.start_frame * pxPerFrame}px; width: {clip.length_frames *
                  pxPerFrame}px;"
                data-clip={clip.id}
                aria-selected={selected}
                onclick={(e) => e.stopPropagation()}
                ondblclick={(e) => {
                  e.stopPropagation();
                  onOpenClip(layer.id, clip);
                }}
                onpointerdown={(e) => pointer.startDrag(e, clip)}
                onpointermove={pointer.onDragMove}
                onpointerup={(e) => pointer.endDrag(e, layer.id)}>
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                <div
                  class="absolute top-0 left-0 h-full w-1.5 cursor-ew-resize touch-none pointer-coarse:w-4"
                  onclick={(e) => e.stopPropagation()}
                  onpointerdown={(e) => pointer.startResize(e, clip, "start")}
                  onpointermove={pointer.onResizeMove}
                  onpointerup={pointer.endResize}>
                </div>
                <!-- Shading over the frames of its transitions -->
                {#if clip.transition_in}
                  <div
                    class="from-base-content/50 pointer-events-none absolute inset-y-0 left-0 bg-linear-to-r to-transparent"
                    style="width: {Math.min(clip.transition_in.frames, clip.length_frames) *
                      pxPerFrame}px;">
                  </div>
                {/if}
                {#if clip.transition_out}
                  <div
                    class="from-base-content/50 pointer-events-none absolute inset-y-0 right-0 bg-linear-to-l to-transparent"
                    style="width: {Math.min(clip.transition_out.frames, clip.length_frames) *
                      pxPerFrame}px;">
                  </div>
                {/if}
                {effectName(clip.effect)}
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                <div
                  class="absolute top-0 right-0 h-full w-1.5 cursor-ew-resize touch-none pointer-coarse:w-4"
                  onclick={(e) => e.stopPropagation()}
                  onpointerdown={(e) => pointer.startResize(e, clip, "end")}
                  onpointermove={pointer.onResizeMove}
                  onpointerup={pointer.endResize}>
                </div>
              </div>
            {/each}
          </div>
        {/each}

        {#if pointer.boxing?.drawn}
          <div
            class="border-base-content/80 bg-base-content/5 outline-base-100/80 pointer-events-none absolute z-25 border border-dashed outline"
            style="left: {Math.min(pointer.boxing.x0, pointer.boxing.x1)}px; top: {Math.min(
              pointer.boxing.y0,
              pointer.boxing.y1,
            )}px; width: {Math.abs(pointer.boxing.x1 - pointer.boxing.x0)}px; height: {Math.abs(
              pointer.boxing.y1 - pointer.boxing.y0,
            )}px;"
            data-testid="select-box">
          </div>
        {/if}

        <div
          class="bg-error pointer-events-none absolute top-0 z-35 h-full w-0.5"
          style="left: {currentFrame * pxPerFrame}px;">
        </div>
      </div>
    </div>
  </div>
</div>

{#if phraseModal}
  <PhraseModal
    phrase={phraseModal.phrase}
    others={phraseModal.track.phrases.filter((p) => p.id !== phraseModal?.phrase?.id)}
    stepTimeMs={project.step_time_ms}
    defaultSpan={newPhraseSpan(phraseModal.track)}
    onSave={savePhrase}
    onDelete={deletePhrase}
    onClose={() => (phraseModal = undefined)} />
{/if}

{#if wordModal && dictionary}
  <WordModal
    word={wordModal.word}
    {dictionary}
    spellings={wordModal.track.spellings}
    onSave={(spelling) => {
      if (wordModal && dictionary)
        respell(wordModal.track, wordModal.word, spelling, dictionary);
      wordModal = undefined;
    }}
    onClose={() => (wordModal = undefined)} />
{/if}

{#if audioModal}
  <AudioClipModal
    clip={audioModal.clip}
    others={project.audio_clips.filter((c) => c.id !== audioModal?.clip?.id)}
    {mediaFiles}
    stepTimeMs={project.step_time_ms}
    defaultStart={audioEnd}
    onSave={saveAudioClip}
    onDelete={() => {
      const id = audioModal?.clip?.id;
      if (id) removeAudioClip(id);
      audioModal = undefined;
    }}
    onClose={() => (audioModal = undefined)} />
{/if}
