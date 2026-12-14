<script lang="ts" module>
  export type Tool = "select" | "pan";
</script>

<script lang="ts">
  import type { BoxMode } from "#lib/boxSelect.js";
  import type { Layout } from "#lib/client/index.js";
  import type { Before, Edge, Range } from "#lib/groupEdit.js";
  import type { Dictionary, LyricsTrack, Phrase, Timed } from "#lib/lipSync.js";
  import type {
    AudioClip,
    BlendMode,
    Clip,
    Layer,
    LayerTarget,
    SequenceProject,
  } from "#lib/sequenceProject.js";
  import type { RulerUnits } from "#lib/timecode.js";

  import PhArrowDown from "~icons/ph/arrow-down";
  import PhArrowUp from "~icons/ph/arrow-up";
  import PhFlagDuotone from "~icons/ph/flag-duotone";
  import PhGearDuotone from "~icons/ph/gear-duotone";
  import PhMicrophoneStageDuotone from "~icons/ph/microphone-stage-duotone";
  import PhPlusDuotone from "~icons/ph/plus-duotone";
  import PhStackPlusDuotone from "~icons/ph/stack-plus-duotone";
  import PhTrashDuotone from "~icons/ph/trash-duotone";
  import PhUploadSimpleDuotone from "~icons/ph/upload-simple-duotone";

  import { edgeStep, forFrame } from "#lib/autoScroll.js";
  import { boxSelection, clipsInBox, itemsInBox } from "#lib/boxSelect.js";
  import { addClips, removeClips, shiftClips } from "#lib/clipEdit.js";
  import {
    before,
    clamp,
    duplicateLayer,
    edgeRange,
    moveEdge,
    moveRange,
  } from "#lib/groupEdit.js";
  import { loadDictionary, phraseAt, respell } from "#lib/lipSync.js";
  import { importLyrics } from "#lib/lyricsImport.js";
  import { totalFrames as computeTotalFrames, effectName } from "#lib/sequenceProject.js";
  import { formatTime, rulerMarks, snapTo } from "#lib/timecode.js";
  import { newId, notify } from "#lib/utils.js";
  import AudioClipModal from "./AudioClipModal.svelte";
  import AudioWaveform from "./AudioWaveform.svelte";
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

  const BLEND_MODES: BlendMode[] = ["normal", "screen", "darken", "lighten", "multiply", "add"];

  // Both the label column and the clip-lane column below render one row
  // per layer from separate `{#each}` blocks (so the clip lanes can scroll
  // horizontally independently of the fixed label column) - this shared
  // height keeps every row lined up between the two. Kept small/fixed
  // deliberately: the full target/blend/opacity editor lives in a popover
  // (triggered by the row's gear icon) rather than inline, so the row
  // itself never needs to grow to fit a stack of form controls.
  const ROW_HEIGHT_PX = 40;

  /** A short, single-line summary of what a layer targets, for its compact
   * row - the full editable form lives in that row's gear-icon popover. */
  function layerSummary(layer: Layer): string {
    const t = layer.target;
    if (t.type === "all") return "Everything";
    if (t.type === "group") {
      const group = layout.groups.find((g) => g.id === t.group_id);
      return `${group?.name ?? "(choose a group)"} (group)`;
    }
    const model = layout.models.find((m) => m.id === t.model_id);
    const name = model?.name ?? "(choose a model)";
    if (t.type === "model") return name;
    const submodel = model?.submodels.find((s) => s.id === t.submodel_id);
    return `${name} / ${submodel?.name ?? "(choose a submodel)"}`;
  }

  function addLayer() {
    const target: LayerTarget = { type: "model", model_id: layout.models[0]?.id ?? "" };
    project.layers = [
      ...project.layers,
      { id: newId(), target, blend_mode: "normal", opacity: 100, clips: [] },
    ];
  }

  function copyLayer(layerId: string) {
    const id = duplicateLayer(project, layerId);
    document.getElementById(`layer-popover-${layerId}`)?.hidePopover();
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

  function setTargetType(layer: Layer, type: LayerTarget["type"]) {
    if (type === "all") {
      layer.target = { type: "all" };
    } else if (type === "model") {
      layer.target = { type: "model", model_id: layout.models[0]?.id ?? "" };
    } else if (type === "group") {
      layer.target = { type: "group", group_id: layout.groups[0]?.id ?? "" };
    } else {
      const model = modelsWithSubmodels[0];
      layer.target = {
        type: "submodel",
        model_id: model?.id ?? "",
        submodel_id: model?.submodels[0]?.id ?? "",
      };
    }
  }

  const modelsWithSubmodels = $derived(layout.models.filter((m) => m.submodels.length > 0));

  function submodelsOf(modelId: string) {
    return layout.models.find((m) => m.id === modelId)?.submodels ?? [];
  }

  function setSubmodelModel(layer: Layer, modelId: string) {
    if (layer.target.type !== "submodel") return;
    layer.target.model_id = modelId;
    layer.target.submodel_id = submodelsOf(modelId)[0]?.id ?? "";
  }

  function snapFrame(frame: number): number {
    return snap ? snapTo(frame, pxPerFrame, project.step_time_ms, units) : frame;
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
  const RULER_PX = 24;
  /** The ruler and the markers, held at the top */
  const HEADER_PX = RULER_PX + MARKERS_PX;

  /**
   * Where the pointer is on the lanes, which scroll with them, unlike the screen. Drags
   * measure with this, so scrolling while dragging moves what's dragged too.
   */
  function at(event: { clientX: number; clientY: number }) {
    const r = lanesEl?.getBoundingClientRect();
    return { x: event.clientX - (r?.left ?? 0), y: event.clientY - (r?.top ?? 0) };
  }

  // --- dragging anything near an edge scrolls that way ---
  let lastDragMove: PointerEvent | undefined;
  let scrollFrame: number | undefined;
  /** When it last scrolled, for how far to go next */
  let lastScrollAt: number | undefined;

  /** Every drag here captures the pointer, so the moves of one are the captured moves */
  function watchDrag(event: PointerEvent) {
    // The moves this replays itself, below
    if (!event.isTrusted) return;
    const target = event.target;
    const dragging =
      event.buttons === 1 &&
      target instanceof Element &&
      target !== scroller &&
      target.hasPointerCapture(event.pointerId);
    lastDragMove = dragging ? event : undefined;
    if (dragging && scrollFrame === undefined) {
      lastScrollAt = undefined;
      scrollFrame = requestAnimationFrame(scrollStep);
    }
  }

  function stopWatching() {
    lastDragMove = undefined;
  }

  function scrollStep(now: number) {
    scrollFrame = undefined;
    const ms = lastScrollAt === undefined ? 1000 / 60 : now - lastScrollAt;
    lastScrollAt = now;
    const e = lastDragMove;
    if (!e || !scroller) return;
    const target = e.target as Element;
    if (!target.isConnected || !target.hasPointerCapture(e.pointerId)) {
      lastDragMove = undefined;
      return;
    }
    // The lanes that can be seen, without the names and ruler held over them
    const view = scroller.getBoundingClientRect();
    const left = labelsEl?.getBoundingClientRect().right ?? view.left;
    const dx = forFrame(edgeStep(e.clientX, left, view.left + scroller.clientWidth), ms);
    const dy = forFrame(
      edgeStep(e.clientY, view.top + HEADER_PX, view.top + scroller.clientHeight),
      ms,
    );
    if (!dx && !dy) {
      // Nearer the middle, so it stops until the pointer goes back to an edge
      if (
        !edgeStep(e.clientX, left, view.left + scroller.clientWidth) &&
        !edgeStep(e.clientY, view.top + HEADER_PX, view.top + scroller.clientHeight)
      )
        return;
      scrollFrame = requestAnimationFrame(scrollStep);
      return;
    }

    const before = [scroller.scrollLeft, scroller.scrollTop];
    scroller.scrollBy(dx, dy);
    // The pointer hasn't moved, but it's somewhere else on the lanes now
    if (scroller.scrollLeft !== before[0] || scroller.scrollTop !== before[1]) {
      target.dispatchEvent(new PointerEvent("pointermove", e));
    }
    scrollFrame = requestAnimationFrame(scrollStep);
  }

  // --- the middle button drags the view about ---
  let panning: { x: number; y: number; left: number; top: number } | undefined = $state();

  function startPan(event: PointerEvent) {
    const onLanes = event.target instanceof Node && !!lanesEl?.contains(event.target);
    const panButton = event.button === 1 || (event.button === 0 && tool === "pan" && onLanes);
    if (!panButton || !scroller) return;
    // Before a clip or the lanes see it
    event.preventDefault();
    event.stopPropagation();
    panning = {
      x: event.clientX,
      y: event.clientY,
      left: scroller.scrollLeft,
      top: scroller.scrollTop,
    };
    scroller.setPointerCapture(event.pointerId);
  }

  function pan(event: PointerEvent) {
    if (!panning || !scroller) return;
    scroller.scrollLeft = panning.left - (event.clientX - panning.x);
    scroller.scrollTop = panning.top - (event.clientY - panning.y);
  }

  function endPan() {
    panning = undefined;
  }

  // --- drawing a box on the lanes' empty space selects the clips it touches ---
  interface Boxing {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    /** What was selected before, for Shift and Ctrl to add to */
    before: string[];
    mode: BoxMode;
    /** Moved far enough to be a box, rather than a click */
    drawn: boolean;
  }
  let boxing: Boxing | undefined = $state();
  /** The click that ends a box isn't a click on the lanes */
  let justBoxed = false;

  function startBox(event: PointerEvent) {
    // A finger scrolls instead
    if (tool !== "select" || event.button !== 0 || event.pointerType === "touch") return;
    const { x, y } = at(event);
    // The ruler moves the playhead, and the markers are dragged
    if (y < HEADER_PX) return;
    boxing = {
      x0: x,
      y0: y,
      x1: x,
      y1: y,
      before: [...selectedIds],
      mode: event.shiftKey ? "add" : event.ctrlKey || event.metaKey ? "toggle" : "replace",
      drawn: false,
    };
  }

  function moveBox(event: PointerEvent) {
    if (!boxing || !lanesEl) return;
    const { x, y } = at(event);
    boxing.x1 = x;
    boxing.y1 = y;
    if (!boxing.drawn) {
      if (Math.hypot(x - boxing.x0, y - boxing.y0) < CLICK_THRESHOLD_PX) return;
      // Only once it's a box, so a click still lands on the layer it's on
      boxing.drawn = true;
      lanesEl.setPointerCapture(event.pointerId);
    }
    // Under the ruler and the audio, the lyrics tracks, then the layers
    const lyricsTop = HEADER_PX + ROW_HEIGHT_PX;
    const phrases = itemsInBox(
      project.lyrics.map((t) => t.phrases),
      boxing,
      { top: lyricsTop, rowPx: LYRICS_ROW_HEIGHT_PX, pxPerFrame },
    );
    const clips = clipsInBox(project.layers, boxing, {
      top: lyricsTop + project.lyrics.length * LYRICS_ROW_HEIGHT_PX,
      rowPx: ROW_HEIGHT_PX,
      pxPerFrame,
    });
    onSelect(boxSelection(boxing.before, [...phrases, ...clips], boxing.mode));
  }

  function endBox() {
    justBoxed = !!boxing?.drawn;
    boxing = undefined;
  }

  /** Clicks on the lanes do nothing in the Pan tool, or as a box is let go */
  function swallowClick(event: MouseEvent) {
    if (tool === "pan" || justBoxed) event.stopPropagation();
    justBoxed = false;
  }

  // A pointerdown+pointerup with less movement than this counts as a
  // click/select rather than a drag.
  const CLICK_THRESHOLD_PX = 3;

  /**
   * Where an audio clip can go without overlapping the clips either side of it on the
   * audio lane. (Clips on a layer can't overlap either: see `groupEdit.ts`, which moves
   * the selected ones together.)
   */
  interface Bounds {
    lower: number;
    upper: number;
  }
  interface Placed {
    id: string;
    start_frame: number;
    length_frames: number;
  }
  /** Where an audio clip can go, between its neighbours on the lane */
  function boundsAmong(items: Placed[], id: string): Bounds {
    const sorted = [...items].sort((a, b) => a.start_frame - b.start_frame);
    const idx = sorted.findIndex((c) => c.id === id);
    const prev = idx > 0 ? sorted[idx - 1] : undefined;
    const next = idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1] : undefined;
    return {
      lower: prev ? prev.start_frame + prev.length_frames : 0,
      upper: next ? next.start_frame : Infinity,
    };
  }

  // Ctrl drops a copy, or Option on a Mac, where Ctrl-click is a right click
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const copying = (e: PointerEvent) => (isMac ? e.altKey : e.ctrlKey);

  interface DragState {
    clip: Clip;
    /** The clips that go with it: the selection, if it's in it */
    ids: string[];
    startX: number;
    startY: number;
    originalStartFrame: number;
    /** The clips moving with it along their own layers, and where they started */
    members: { clip: Clip; start: number }[];
    /** How far they can go together */
    range: Range;
    /**
     * Where the clips would go, while they're dragged off their layer, copied, or
     * several at once. They stay where they are until they're let go.
     */
    shifted?: {
      layers: number;
      frames: number;
      copy: boolean;
      result: ReturnType<typeof shiftClips>;
    };
  }
  let dragging: DragState | null = $state(null);

  /** The clips in `ids`, as they are in the project, so they can be changed */
  const clipsWithIds = (ids: string[]) =>
    project.layers.flatMap((l) => l.clips.filter((c) => ids.includes(c.id)));

  function startDrag(event: PointerEvent, clip: Clip) {
    event.stopPropagation();
    const ids = selectedIds.includes(clip.id) ? [...selectedIds] : [clip.id];
    dragging = {
      clip,
      ids,
      startX: at(event).x,
      startY: at(event).y,
      originalStartFrame: clip.start_frame,
      members: clipsWithIds(ids).map((c) => ({ clip: c, start: c.start_frame })),
      range: moveRange(project.layers, ids),
    };
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  }

  function onDragMove(event: PointerEvent) {
    if (!dragging) return;
    const deltaFrames = Math.round((at(event).x - dragging.startX) / pxPerFrame);
    const wanted = snapFrame(dragging.originalStartFrame + deltaFrames);
    const layers = Math.round((at(event).y - dragging.startY) / ROW_HEIGHT_PX);
    const copy = copying(event);

    // Along their own layers, the clips slide together until one meets a clip that isn't
    // moving, or the start
    if (!copy && layers === 0) {
      dragging.shifted = undefined;
      const frames = clamp(dragging.range, wanted - dragging.originalStartFrame);
      for (const { clip, start } of dragging.members) clip.start_frame = start + frames;
      return;
    }

    // Onto other layers, or copied, they stay put and an outline shows where they'd go
    for (const { clip, start } of dragging.members) clip.start_frame = start;
    const frames = wanted - dragging.originalStartFrame;
    const result = shiftClips(
      $state.snapshot(project) as SequenceProject,
      dragging.ids,
      layers,
      frames,
      copy,
    );
    dragging.shifted = { layers, frames, copy, result };
  }

  /** Outlines of where the clips being dragged would go */
  const ghosts = $derived.by(() => {
    const shifted = dragging?.shifted;
    if (!dragging || !shifted) return [];
    const ids = dragging.ids;
    return project.layers.flatMap((layer, i) =>
      layer.clips
        .filter((c) => ids.includes(c.id))
        .map((c) => ({
          layerId: project.layers[i + shifted.layers]?.id,
          start_frame: c.start_frame + shifted.frames,
          length_frames: c.length_frames,
        })),
    );
  });
  const ghostsFit = $derived.by(() => {
    const shifted = dragging?.shifted;
    return !!shifted && "placement" in shifted.result;
  });

  function endDrag(event: PointerEvent, layerId: string) {
    if (!dragging) return;
    const moved = Math.hypot(at(event).x - dragging.startX, at(event).y - dragging.startY);
    if (moved >= CLICK_THRESHOLD_PX) onDragMove(event);
    const { clip, ids, shifted } = dragging;
    dragging = null;

    if (shifted && moved >= CLICK_THRESHOLD_PX) {
      if ("error" in shifted.result) {
        notify(shifted.result.error, "warning");
        return;
      }
      if (!shifted.copy) removeClips(project, ids);
      onPlaced(addClips(project, $state.snapshot(shifted.result.placement)));
      return;
    }

    if (moved < CLICK_THRESHOLD_PX) {
      onSelectClip(layerId, clip, event.shiftKey || event.ctrlKey || event.metaKey);
    }
  }

  const MIN_CLIP_LENGTH_FRAMES = 1;

  interface ResizeState {
    clip: Clip;
    edge: Edge;
    startX: number;
    /** The clip being dragged by its end, as it was */
    was: Before;
    /** The clips whose same end moves with it: the selection, if it's in it */
    members: { clip: Clip; was: Before }[];
    /** How far that end of all of them can go */
    range: Range;
  }
  let resizing: ResizeState | null = $state(null);

  function startResize(event: PointerEvent, clip: Clip, edge: Edge) {
    event.stopPropagation();
    const ids = selectedIds.includes(clip.id) ? [...selectedIds] : [clip.id];
    resizing = {
      clip,
      edge,
      startX: at(event).x,
      was: before(clip),
      members: clipsWithIds(ids).map((c) => ({ clip: c, was: before(c) })),
      range: edgeRange(project.layers, ids, edge),
    };
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  }

  function onResizeMove(event: PointerEvent) {
    if (!resizing) return;
    const deltaFrames = Math.round((at(event).x - resizing.startX) / pxPerFrame);
    // The dragged end snaps, and the others move as far as it does
    const { start, length } = resizing.was;
    const from = resizing.edge === "start" ? start : start + length;
    const frames = clamp(resizing.range, snapFrame(from + deltaFrames) - from);
    for (const { clip, was } of resizing.members) {
      moveEdge(clip, was, resizing.edge, frames, project.step_time_ms);
    }
  }

  function endResize() {
    resizing = null;
  }

  // --- audio lane: same drag/resize shape as visual clips (reusing
  // `boundsAmong`), but tracked separately since AudioClip has no `.effect`
  // and audio clips are never passed to `onSelectClip` (which expects a
  // visual `Clip` for the ClipModal) - clicking one opens its own small
  // popover (file picker + delete) instead. ---
  interface AudioDragState {
    clip: AudioClip;
    startX: number;
    originalStartFrame: number;
    bounds: Bounds;
  }
  let audioDragging: AudioDragState | null = $state(null);

  function startAudioDrag(event: PointerEvent, clip: AudioClip) {
    event.stopPropagation();
    audioDragging = {
      clip,
      startX: at(event).x,
      originalStartFrame: clip.start_frame,
      bounds: boundsAmong(project.audio_clips, clip.id),
    };
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  }

  function onAudioDragMove(event: PointerEvent) {
    if (!audioDragging) return;
    const deltaFrames = Math.round((at(event).x - audioDragging.startX) / pxPerFrame);
    const wanted = snapFrame(audioDragging.originalStartFrame + deltaFrames);
    const maxStart = audioDragging.bounds.upper - audioDragging.clip.length_frames;
    audioDragging.clip.start_frame = Math.max(
      audioDragging.bounds.lower,
      Math.min(wanted, maxStart),
    );
  }

  function endAudioDrag(event: PointerEvent) {
    if (!audioDragging) return;
    const moved = Math.abs(at(event).x - audioDragging.startX);
    const clip = audioDragging.clip;
    audioDragging = null;

    if (moved < CLICK_THRESHOLD_PX) audioModal = { clip };
  }

  interface AudioResizeState {
    clip: AudioClip;
    edge: "left" | "right";
    startX: number;
    originalStartFrame: number;
    originalLengthFrames: number;
    originalSourceOffsetSeconds: number;
    bounds: Bounds;
  }
  let audioResizing: AudioResizeState | null = $state(null);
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
    busy = !!(dragging || resizing || audioDragging || audioResizing || markerBusy);
  });

  function startAudioResize(event: PointerEvent, clip: AudioClip, edge: "left" | "right") {
    event.stopPropagation();
    audioResizing = {
      clip,
      edge,
      startX: at(event).x,
      originalStartFrame: clip.start_frame,
      originalLengthFrames: clip.length_frames,
      originalSourceOffsetSeconds: clip.source_offset_seconds,
      bounds: boundsAmong(project.audio_clips, clip.id),
    };
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  }

  function onAudioResizeMove(event: PointerEvent) {
    if (!audioResizing) return;
    const deltaFrames = Math.round((at(event).x - audioResizing.startX) / pxPerFrame);

    if (audioResizing.edge === "right") {
      const snappedLength = snapFrame(audioResizing.originalLengthFrames + deltaFrames);
      audioResizing.clip.length_frames = Math.max(
        MIN_CLIP_LENGTH_FRAMES,
        Math.min(snappedLength, audioResizing.bounds.upper - audioResizing.originalStartFrame),
      );
    } else {
      // As with visual clips: shortening from the left pushes start_frame
      // forward and shrinks length by the same amount, clamped to the
      // previous neighbor and the minimum length. The trimmed-away audio is
      // genuinely skipped (not just visually shortened): source_offset_seconds
      // advances by the same number of frames' worth of seconds, so the
      // clip keeps playing the same underlying content from a later point.
      const snappedStart = snapFrame(audioResizing.originalStartFrame + deltaFrames);
      const maxDelta = audioResizing.originalLengthFrames - MIN_CLIP_LENGTH_FRAMES;
      const minDelta = audioResizing.bounds.lower - audioResizing.originalStartFrame;
      const clampedDelta = Math.min(
        maxDelta,
        Math.max(minDelta, snappedStart - audioResizing.originalStartFrame),
      );
      audioResizing.clip.start_frame = audioResizing.originalStartFrame + clampedDelta;
      audioResizing.clip.length_frames = audioResizing.originalLengthFrames - clampedDelta;
      audioResizing.clip.source_offset_seconds =
        audioResizing.originalSourceOffsetSeconds +
        (clampedDelta * project.step_time_ms) / 1000;
    }
  }

  function endAudioResize() {
    audioResizing = null;
  }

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
  class:cursor-grabbing={!!panning}
  data-testid="timeline-scroller"
  onpointerdowncapture={startPan}
  onpointermove={pan}
  onpointerup={endPan}
  onpointercancel={endPan}
  onmousedown={(e) => {
    // Not the browser's own scrolling, or pasting on Linux
    if (e.button === 1) e.preventDefault();
  }}
  onpointermovecapture={watchDrag}
  onpointerupcapture={stopWatching}
  onpointercancelcapture={stopWatching}>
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
            ? "Upload some audio on the Sequences page first"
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
        <div
          class="border-base-300 flex items-center gap-1 border-b px-2 text-xs"
          class:bg-base-100={layer.id !== activeLayerId}
          class:bg-base-200={layer.id === activeLayerId}
          style="height: {ROW_HEIGHT_PX}px;">
          <span class="grow truncate" title={layerSummary(layer)}>
            {layerSummary(layer)}
          </span>
          <button
            popovertarget="layer-popover-{layer.id}"
            style="anchor-name:--layer-anchor-{layer.id}"
            class="btn btn-ghost btn-xs"
            aria-label="Edit layer">
            <PhGearDuotone />
          </button>
          <button
            class="btn btn-ghost btn-xs"
            aria-label="Add clip ({layer.clips.length} so far)"
            onclick={() => onRequestAddClip(layer.id)}>
            <PhPlusDuotone />
          </button>
          <button
            class="btn btn-ghost btn-xs max-sm:hidden"
            aria-label="Move layer up"
            disabled={index === 0}
            onclick={() => moveLayer(index, -1)}>
            <PhArrowUp />
          </button>
          <button
            class="btn btn-ghost btn-xs max-sm:hidden"
            aria-label="Move layer down"
            disabled={index === project.layers.length - 1}
            onclick={() => moveLayer(index, 1)}>
            <PhArrowDown />
          </button>
          <button
            class="btn btn-ghost btn-xs max-sm:hidden"
            aria-label="Remove layer"
            onclick={() => removeLayer(layer.id)}>
            <PhTrashDuotone />
          </button>
        </div>

        <!-- Anchored to the gear button above via CSS anchor positioning (the
           same native-popover pattern PatternPicker.svelte already uses) -
           this is where all the "heavy" editing controls live, so the row
           itself never has to grow to fit them.

           Deliberately no `display`-affecting utility (flex, etc.) on this
           `[popover]` element itself: the browser's UA stylesheet hides a
           closed popover via `[popover] { display: none }`, and a Tailwind
           utility class of equal specificity loaded later in the cascade
           can win that fight, leaving the "closed" popover still laid out
           in-flow (and able to intercept clicks on whatever's below it,
           e.g. the Add Layer button) even though it's invisible. All
           layout classes live on the inner wrapper instead, which is only
           ever rendered while its ancestor popover is actually open. -->
        <div
          popover
          id="layer-popover-{layer.id}"
          class="dropdown rounded-box bg-base-100 border-base-300 w-72 max-w-[calc(100vw-1rem)] border p-3 text-sm shadow-sm"
          style="position-anchor:--layer-anchor-{layer.id};">
          <div class="flex flex-col gap-2">
            <span class="font-semibold">Target</span>
            <select
              class="select select-sm"
              value={layer.target.type}
              onchange={(e) =>
                setTargetType(layer, e.currentTarget.value as LayerTarget["type"])}>
              <option value="all">Everything</option>
              <option value="model">Model</option>
              <option value="group">Group</option>
              <option value="submodel">Submodel</option>
            </select>

            {#if layer.target.type === "model"}
              <select class="select select-sm" bind:value={layer.target.model_id}>
                {#each layout.models as m (m.id)}
                  <option value={m.id}>{m.name}</option>
                {/each}
              </select>
            {:else if layer.target.type === "group"}
              <select class="select select-sm" bind:value={layer.target.group_id}>
                {#each layout.groups as g (g.id)}
                  <option value={g.id}>{g.name}</option>
                {/each}
              </select>
            {:else if layer.target.type === "submodel"}
              <label class="flex flex-col gap-1">
                <span class="text-xs opacity-70">Model</span>
                <select
                  class="select select-sm"
                  value={layer.target.model_id}
                  onchange={(e) => setSubmodelModel(layer, e.currentTarget.value)}>
                  {#each modelsWithSubmodels as m (m.id)}
                    <option value={m.id}>{m.name}</option>
                  {/each}
                </select>
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-xs opacity-70">Submodel</span>
                <select class="select select-sm" bind:value={layer.target.submodel_id}>
                  {#each submodelsOf(layer.target.model_id) as s (s.id)}
                    <option value={s.id}>{s.name}</option>
                  {/each}
                </select>
              </label>
            {/if}

            <div class="divider my-0"></div>

            <span class="font-semibold">Blend</span>
            <select class="select select-sm" bind:value={layer.blend_mode}>
              {#each BLEND_MODES as mode (mode)}
                <option value={mode}>{mode}</option>
              {/each}
            </select>
            <label class="flex items-center gap-2">
              <span class="text-xs opacity-70">Opacity</span>
              <input
                type="range"
                min="0"
                max="100"
                bind:value={layer.opacity}
                class="range range-sm grow" />
              <span class="w-10 text-right text-xs">{layer.opacity}%</span>
            </label>

            <button
              class="btn btn-sm"
              onclick={() => copyLayer(layer.id)}
              title="A copy of the layer and its clips, straight below it">
              <PhStackPlusDuotone /> Duplicate layer
            </button>

            <!-- On phones, the row only has room for the gear and adding a clip -->
            <div class="flex gap-1 sm:hidden">
              <button
                class="btn btn-sm grow"
                disabled={index === 0}
                onclick={() => moveLayer(index, -1)}>
                <PhArrowUp /> Up
              </button>
              <button
                class="btn btn-sm grow"
                disabled={index === project.layers.length - 1}
                onclick={() => moveLayer(index, 1)}>
                <PhArrowDown /> Down
              </button>
              <button
                class="btn btn-sm btn-error btn-soft grow"
                onclick={() => removeLayer(layer.id)}>
                <PhTrashDuotone /> Remove
              </button>
            </div>
          </div>
        </div>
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
        onclickcapture={swallowClick}
        ondblclickcapture={(e) => tool === "pan" && e.stopPropagation()}
        onpointerdown={startBox}
        onpointerup={endBox}
        onpointercancel={endBox}
        onpointermove={(e) => {
          trackHover(e);
          moveBox(e);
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
          {snapFrame}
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
              onpointerdown={(e) => startAudioDrag(e, clip)}
              onpointermove={onAudioDragMove}
              onpointerup={endAudioDrag}>
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <div
                class="absolute top-0 left-0 z-10 h-full w-1.5 cursor-ew-resize touch-none pointer-coarse:w-4"
                onclick={(e) => e.stopPropagation()}
                onpointerdown={(e) => startAudioResize(e, clip, "left")}
                onpointermove={onAudioResizeMove}
                onpointerup={endAudioResize}>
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
                onpointerdown={(e) => startAudioResize(e, clip, "right")}
                onpointermove={onAudioResizeMove}
                onpointerup={endAudioResize}>
              </div>
            </div>
          {/each}
        </div>

        {#each project.lyrics as track, index (track.id)}
          <LyricsLane
            bind:track={project.lyrics[index]}
            {pxPerFrame}
            {snapFrame}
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
            {#each ghosts.filter((g) => g.layerId === layer.id) as ghost, i (i)}
              <div
                class="pointer-events-none absolute top-0 z-10 h-full rounded-sm border-2 border-dashed {ghostsFit
                  ? 'border-success bg-success/20'
                  : 'border-error bg-error/20'}"
                style="left: {ghost.start_frame * pxPerFrame}px; width: {ghost.length_frames *
                  pxPerFrame}px;">
              </div>
            {/each}
            {#each layer.clips as clip (clip.id)}
              {@const selected = selectedIds.includes(clip.id)}
              {@const leaving =
                dragging?.shifted && !dragging.shifted.copy && dragging.ids.includes(clip.id)}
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
                onpointerdown={(e) => startDrag(e, clip)}
                onpointermove={onDragMove}
                onpointerup={(e) => endDrag(e, layer.id)}>
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                <div
                  class="absolute top-0 left-0 h-full w-1.5 cursor-ew-resize touch-none pointer-coarse:w-4"
                  onclick={(e) => e.stopPropagation()}
                  onpointerdown={(e) => startResize(e, clip, "start")}
                  onpointermove={onResizeMove}
                  onpointerup={endResize}>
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
                  onpointerdown={(e) => startResize(e, clip, "end")}
                  onpointermove={onResizeMove}
                  onpointerup={endResize}>
                </div>
              </div>
            {/each}
          </div>
        {/each}

        {#if boxing?.drawn}
          <div
            class="border-base-content/80 bg-base-content/5 outline-base-100/80 pointer-events-none absolute z-25 border border-dashed outline"
            style="left: {Math.min(boxing.x0, boxing.x1)}px; top: {Math.min(
              boxing.y0,
              boxing.y1,
            )}px; width: {Math.abs(boxing.x1 - boxing.x0)}px; height: {Math.abs(
              boxing.y1 - boxing.y0,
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
