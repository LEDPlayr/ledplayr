/**
 * What the pointer does on the sequence editor's timeline: dragging and resizing clips,
 * drawing a box to select, panning, and scrolling when a drag reaches an edge. The
 * timeline draws; this changes the project as the pointer moves.
 */
import type { BoxMode } from "#lib/boxSelect.js";
import type { Before, Edge, Range } from "#lib/groupEdit.js";
import type { AudioClip, Clip, SequenceProject } from "#lib/sequenceProject.js";
import type { RulerUnits } from "#lib/timecode.js";

import { edgeStep, forFrame } from "#lib/autoScroll.js";
import { boxSelection, clipsInBox, itemsInBox } from "#lib/boxSelect.js";
import { addClips, removeClips, shiftClips } from "#lib/clipEdit.js";
import { before, clamp, edgeRange, moveEdge, moveRange } from "#lib/groupEdit.js";
import { snapTo } from "#lib/timecode.js";
import { notify } from "#lib/utils.js";

export type Tool = "select" | "pan";

/** The height of a layer's row, and of the audio lane */
export const ROW_HEIGHT_PX = 40;
/** The ruler's height */
export const RULER_PX = 24;
/** A press that moves less than this is a click rather than a drag */
export const CLICK_THRESHOLD_PX = 3;
const MIN_CLIP_LENGTH_FRAMES = 1;

/** What the timeline tells the pointer about itself, read as it's needed */
export interface TimelineView {
  readonly project: SequenceProject;
  readonly pxPerFrame: number;
  readonly snap: boolean;
  readonly units: RulerUnits;
  readonly tool: Tool;
  readonly selectedIds: string[];
  /** The ruler and the markers, held at the top of the lanes */
  readonly headerPx: number;
  readonly lyricsRowPx: number;
  /** What scrolls */
  readonly scroller?: HTMLElement;
  /** The layers' names, held at the left */
  readonly labels?: HTMLElement;
  /** The lanes, which scroll with the clips */
  readonly lanes?: HTMLElement;
  /** Clips and phrases were selected by drawing a box */
  onSelect(ids: string[]): void;
  /** A click on a clip. With `add`, it's added to or taken from the selection. */
  onSelectClip(layerId: string, clip: Clip, add: boolean): void;
  /** Clips were dragged to another layer, or copied, and these are where they went */
  onPlaced(ids: string[]): void;
  /** A click on an audio clip */
  onOpenAudio(clip: AudioClip): void;
}

interface Point {
  clientX: number;
  clientY: number;
}

/** Where an audio clip can go, between the clips either side of it on the lane */
export interface Bounds {
  lower: number;
  upper: number;
}

interface Placed {
  id: string;
  start_frame: number;
  length_frames: number;
}

/** Where a clip can go among others that can't overlap it */
export function boundsAmong(items: Placed[], id: string): Bounds {
  const sorted = [...items].sort((a, b) => a.start_frame - b.start_frame);
  const idx = sorted.findIndex((c) => c.id === id);
  const prev = idx > 0 ? sorted[idx - 1] : undefined;
  const next = idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1] : undefined;
  return {
    lower: prev ? prev.start_frame + prev.length_frames : 0,
    upper: next ? next.start_frame : Infinity,
  };
}

/** An audio clip as it was before its end was dragged */
export interface AudioWas {
  start: number;
  length: number;
  offsetSeconds: number;
}

/**
 * An audio clip with an end moved to `wanted`: the start frame for the left end, the
 * length for the right. Trimming the left skips that much of the audio, so the rest
 * plays when it did.
 */
export function resizeAudio(
  was: AudioWas,
  edge: "left" | "right",
  wanted: number,
  bounds: Bounds,
  stepTimeMs: number,
): Pick<AudioClip, "start_frame" | "length_frames" | "source_offset_seconds"> {
  if (edge === "right") {
    const length = Math.max(MIN_CLIP_LENGTH_FRAMES, Math.min(wanted, bounds.upper - was.start));
    return {
      start_frame: was.start,
      length_frames: length,
      source_offset_seconds: was.offsetSeconds,
    };
  }
  const delta = Math.min(
    was.length - MIN_CLIP_LENGTH_FRAMES,
    Math.max(bounds.lower - was.start, wanted - was.start),
  );
  return {
    start_frame: was.start + delta,
    length_frames: was.length - delta,
    source_offset_seconds: was.offsetSeconds + (delta * stepTimeMs) / 1000,
  };
}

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
   * Where the clips would go, while they're dragged off their layer, copied, or several
   * at once. They stay where they are until they're let go.
   */
  shifted?: {
    layers: number;
    frames: number;
    copy: boolean;
    result: ReturnType<typeof shiftClips>;
  };
}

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

interface AudioDragState {
  clip: AudioClip;
  startX: number;
  originalStartFrame: number;
  bounds: Bounds;
}

interface AudioResizeState {
  clip: AudioClip;
  edge: "left" | "right";
  startX: number;
  was: AudioWas;
  bounds: Bounds;
}

// Ctrl drops a copy, or Option on a Mac, where Ctrl-click is a right click
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const copying = (e: PointerEvent) => (isMac ? e.altKey : e.ctrlKey);

const capture = (event: PointerEvent) =>
  (event.currentTarget as Element).setPointerCapture(event.pointerId);

export class TimelinePointer {
  dragging: DragState | null = $state(null);
  resizing: ResizeState | null = $state(null);
  audioDragging: AudioDragState | null = $state(null);
  audioResizing: AudioResizeState | null = $state(null);
  panning: { x: number; y: number; left: number; top: number } | undefined = $state();
  boxing: Boxing | undefined = $state();
  /** The click that ends a box isn't a click on the lanes */
  #justBoxed = false;

  // Dragging anything near an edge scrolls that way
  #lastDragMove: PointerEvent | undefined;
  #scrollFrame: number | undefined;
  /** When it last scrolled, for how far to go next */
  #lastScrollAt: number | undefined;

  constructor(private view: TimelineView) {}

  /** A clip's being dragged or resized, which is one change when it's let go */
  get busy(): boolean {
    return !!(this.dragging || this.resizing || this.audioDragging || this.audioResizing);
  }

  snapFrame = (frame: number): number => {
    const { snap, pxPerFrame, project, units } = this.view;
    return snap ? snapTo(frame, pxPerFrame, project.step_time_ms, units) : frame;
  };

  /**
   * Where the pointer is on the lanes, which scroll with them, unlike the screen. Drags
   * measure with this, so scrolling while dragging moves what's dragged too.
   */
  at(event: Point) {
    const r = this.view.lanes?.getBoundingClientRect();
    return { x: event.clientX - (r?.left ?? 0), y: event.clientY - (r?.top ?? 0) };
  }

  /** Every drag here captures the pointer, so the moves of one are the captured moves */
  watchDrag = (event: PointerEvent) => {
    // The moves this replays itself, below
    if (!event.isTrusted) return;
    const target = event.target;
    const dragging =
      event.buttons === 1 &&
      target instanceof Element &&
      target !== this.view.scroller &&
      target.hasPointerCapture(event.pointerId);
    this.#lastDragMove = dragging ? event : undefined;
    if (dragging && this.#scrollFrame === undefined) {
      this.#lastScrollAt = undefined;
      this.#scrollFrame = requestAnimationFrame(this.#scrollStep);
    }
  };

  stopWatching = () => {
    this.#lastDragMove = undefined;
  };

  #scrollStep = (now: number) => {
    this.#scrollFrame = undefined;
    const ms = this.#lastScrollAt === undefined ? 1000 / 60 : now - this.#lastScrollAt;
    this.#lastScrollAt = now;
    const e = this.#lastDragMove;
    const { scroller, labels, headerPx } = this.view;
    if (!e || !scroller) return;
    const target = e.target as Element;
    if (!target.isConnected || !target.hasPointerCapture(e.pointerId)) {
      this.#lastDragMove = undefined;
      return;
    }
    // The lanes that can be seen, without the names and ruler held over them
    const view = scroller.getBoundingClientRect();
    const left = labels?.getBoundingClientRect().right ?? view.left;
    const across = edgeStep(e.clientX, left, view.left + scroller.clientWidth);
    const down = edgeStep(e.clientY, view.top + headerPx, view.top + scroller.clientHeight);
    const dx = forFrame(across, ms);
    const dy = forFrame(down, ms);
    if (!dx && !dy) {
      // Nearer the middle, so it stops until the pointer goes back to an edge
      if (!across && !down) return;
      this.#scrollFrame = requestAnimationFrame(this.#scrollStep);
      return;
    }

    const was = [scroller.scrollLeft, scroller.scrollTop];
    scroller.scrollBy(dx, dy);
    // The pointer hasn't moved, but it's somewhere else on the lanes now
    if (scroller.scrollLeft !== was[0] || scroller.scrollTop !== was[1]) {
      target.dispatchEvent(new PointerEvent("pointermove", e));
    }
    this.#scrollFrame = requestAnimationFrame(this.#scrollStep);
  };

  // --- the middle button drags the view about, as does the Pan tool ---
  startPan = (event: PointerEvent) => {
    const { lanes, scroller, tool } = this.view;
    const onLanes = event.target instanceof Node && !!lanes?.contains(event.target);
    const panButton = event.button === 1 || (event.button === 0 && tool === "pan" && onLanes);
    if (!panButton || !scroller) return;
    // Before a clip or the lanes see it
    event.preventDefault();
    event.stopPropagation();
    this.panning = {
      x: event.clientX,
      y: event.clientY,
      left: scroller.scrollLeft,
      top: scroller.scrollTop,
    };
    scroller.setPointerCapture(event.pointerId);
  };

  pan = (event: PointerEvent) => {
    const { scroller } = this.view;
    if (!this.panning || !scroller) return;
    scroller.scrollLeft = this.panning.left - (event.clientX - this.panning.x);
    scroller.scrollTop = this.panning.top - (event.clientY - this.panning.y);
  };

  endPan = () => {
    this.panning = undefined;
  };

  // --- drawing a box on the lanes' empty space selects the clips it touches ---
  startBox = (event: PointerEvent) => {
    // A finger scrolls instead
    if (this.view.tool !== "select" || event.button !== 0 || event.pointerType === "touch") {
      return;
    }
    const { x, y } = this.at(event);
    // The ruler moves the playhead, and the markers are dragged
    if (y < this.view.headerPx) return;
    this.boxing = {
      x0: x,
      y0: y,
      x1: x,
      y1: y,
      before: [...this.view.selectedIds],
      mode: event.shiftKey ? "add" : event.ctrlKey || event.metaKey ? "toggle" : "replace",
      drawn: false,
    };
  };

  moveBox = (event: PointerEvent) => {
    const { boxing } = this;
    const { lanes, project, headerPx, lyricsRowPx, pxPerFrame } = this.view;
    if (!boxing || !lanes) return;
    const { x, y } = this.at(event);
    boxing.x1 = x;
    boxing.y1 = y;
    if (!boxing.drawn) {
      if (Math.hypot(x - boxing.x0, y - boxing.y0) < CLICK_THRESHOLD_PX) return;
      // Only once it's a box, so a click still lands on the layer it's on
      boxing.drawn = true;
      lanes.setPointerCapture(event.pointerId);
    }
    // Under the ruler and the audio, the lyrics tracks, then the layers
    const lyricsTop = headerPx + ROW_HEIGHT_PX;
    const phrases = itemsInBox(
      project.lyrics.map((t) => t.phrases),
      boxing,
      { top: lyricsTop, rowPx: lyricsRowPx, pxPerFrame },
    );
    const clips = clipsInBox(project.layers, boxing, {
      top: lyricsTop + project.lyrics.length * lyricsRowPx,
      rowPx: ROW_HEIGHT_PX,
      pxPerFrame,
    });
    this.view.onSelect(boxSelection(boxing.before, [...phrases, ...clips], boxing.mode));
  };

  endBox = () => {
    this.#justBoxed = !!this.boxing?.drawn;
    this.boxing = undefined;
  };

  /** Clicks on the lanes do nothing in the Pan tool, or as a box is let go */
  swallowClick = (event: MouseEvent) => {
    if (this.view.tool === "pan" || this.#justBoxed) event.stopPropagation();
    this.#justBoxed = false;
  };

  // --- dragging clips, along their layers or onto others ---

  /** The clips in `ids`, as they are in the project, so they can be changed */
  #clipsWithIds(ids: string[]) {
    return this.view.project.layers.flatMap((l) => l.clips.filter((c) => ids.includes(c.id)));
  }

  /** The selection, if the clip's in it, or just the clip */
  #withSelection(clip: { id: string }) {
    const selected = this.view.selectedIds;
    return selected.includes(clip.id) ? [...selected] : [clip.id];
  }

  startDrag = (event: PointerEvent, clip: Clip) => {
    event.stopPropagation();
    const ids = this.#withSelection(clip);
    const { x, y } = this.at(event);
    this.dragging = {
      clip,
      ids,
      startX: x,
      startY: y,
      originalStartFrame: clip.start_frame,
      members: this.#clipsWithIds(ids).map((c) => ({ clip: c, start: c.start_frame })),
      range: moveRange(this.view.project.layers, ids),
    };
    capture(event);
  };

  onDragMove = (event: PointerEvent) => {
    const { dragging } = this;
    if (!dragging) return;
    const { x, y } = this.at(event);
    const deltaFrames = Math.round((x - dragging.startX) / this.view.pxPerFrame);
    const wanted = this.snapFrame(dragging.originalStartFrame + deltaFrames);
    const layers = Math.round((y - dragging.startY) / ROW_HEIGHT_PX);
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
    const project = $state.snapshot(this.view.project) as SequenceProject;
    const result = shiftClips(project, dragging.ids, layers, frames, copy);
    dragging.shifted = { layers, frames, copy, result };
  };

  /** Outlines of where the clips being dragged would go */
  ghosts = $derived.by(() => {
    const shifted = this.dragging?.shifted;
    if (!this.dragging || !shifted) return [];
    const ids = this.dragging.ids;
    const layers = this.view.project.layers;
    return layers.flatMap((layer, i) =>
      layer.clips
        .filter((c) => ids.includes(c.id))
        .map((c) => ({
          layerId: layers[i + shifted.layers]?.id,
          start_frame: c.start_frame + shifted.frames,
          length_frames: c.length_frames,
        })),
    );
  });

  /** The outlines are somewhere the clips can go */
  ghostsFit = $derived.by(() => {
    const shifted = this.dragging?.shifted;
    return !!shifted && "placement" in shifted.result;
  });

  endDrag = (event: PointerEvent, layerId: string) => {
    if (!this.dragging) return;
    const { x, y } = this.at(event);
    const moved = Math.hypot(x - this.dragging.startX, y - this.dragging.startY);
    if (moved >= CLICK_THRESHOLD_PX) this.onDragMove(event);
    const { clip, ids, shifted } = this.dragging;
    this.dragging = null;

    if (shifted && moved >= CLICK_THRESHOLD_PX) {
      if ("error" in shifted.result) {
        notify(shifted.result.error, "warning");
        return;
      }
      const project = this.view.project;
      if (!shifted.copy) removeClips(project, ids);
      this.view.onPlaced(addClips(project, $state.snapshot(shifted.result.placement)));
      return;
    }

    if (moved < CLICK_THRESHOLD_PX) {
      this.view.onSelectClip(layerId, clip, event.shiftKey || event.ctrlKey || event.metaKey);
    }
  };

  // --- dragging a clip's end, and the same end of the others selected ---
  startResize = (event: PointerEvent, clip: Clip, edge: Edge) => {
    event.stopPropagation();
    const ids = this.#withSelection(clip);
    this.resizing = {
      clip,
      edge,
      startX: this.at(event).x,
      was: before(clip),
      members: this.#clipsWithIds(ids).map((c) => ({ clip: c, was: before(c) })),
      range: edgeRange(this.view.project.layers, ids, edge),
    };
    capture(event);
  };

  onResizeMove = (event: PointerEvent) => {
    const { resizing } = this;
    if (!resizing) return;
    const deltaFrames = Math.round((this.at(event).x - resizing.startX) / this.view.pxPerFrame);
    // The dragged end snaps, and the others move as far as it does
    const { start, length } = resizing.was;
    const from = resizing.edge === "start" ? start : start + length;
    const frames = clamp(resizing.range, this.snapFrame(from + deltaFrames) - from);
    for (const { clip, was } of resizing.members) {
      moveEdge(clip, was, resizing.edge, frames, this.view.project.step_time_ms);
    }
  };

  endResize = () => {
    this.resizing = null;
  };

  // --- the audio lane: one clip at a time, between its neighbours ---
  startAudioDrag = (event: PointerEvent, clip: AudioClip) => {
    event.stopPropagation();
    this.audioDragging = {
      clip,
      startX: this.at(event).x,
      originalStartFrame: clip.start_frame,
      bounds: boundsAmong(this.view.project.audio_clips, clip.id),
    };
    capture(event);
  };

  onAudioDragMove = (event: PointerEvent) => {
    const drag = this.audioDragging;
    if (!drag) return;
    const deltaFrames = Math.round((this.at(event).x - drag.startX) / this.view.pxPerFrame);
    const wanted = this.snapFrame(drag.originalStartFrame + deltaFrames);
    const maxStart = drag.bounds.upper - drag.clip.length_frames;
    drag.clip.start_frame = Math.max(drag.bounds.lower, Math.min(wanted, maxStart));
  };

  endAudioDrag = (event: PointerEvent) => {
    if (!this.audioDragging) return;
    const moved = Math.abs(this.at(event).x - this.audioDragging.startX);
    const clip = this.audioDragging.clip;
    this.audioDragging = null;
    if (moved < CLICK_THRESHOLD_PX) this.view.onOpenAudio(clip);
  };

  startAudioResize = (event: PointerEvent, clip: AudioClip, edge: "left" | "right") => {
    event.stopPropagation();
    this.audioResizing = {
      clip,
      edge,
      startX: this.at(event).x,
      was: {
        start: clip.start_frame,
        length: clip.length_frames,
        offsetSeconds: clip.source_offset_seconds,
      },
      bounds: boundsAmong(this.view.project.audio_clips, clip.id),
    };
    capture(event);
  };

  onAudioResizeMove = (event: PointerEvent) => {
    const resize = this.audioResizing;
    if (!resize) return;
    const deltaFrames = Math.round((this.at(event).x - resize.startX) / this.view.pxPerFrame);
    const { was, edge } = resize;
    const wanted = this.snapFrame(
      edge === "right" ? was.length + deltaFrames : was.start + deltaFrames,
    );
    const step = this.view.project.step_time_ms;
    Object.assign(resize.clip, resizeAudio(was, edge, wanted, resize.bounds, step));
  };

  endAudioResize = () => {
    this.audioResizing = null;
  };
}
