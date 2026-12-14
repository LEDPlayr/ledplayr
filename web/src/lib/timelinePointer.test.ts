import type { SequenceProject } from "#lib/sequenceProject.js";
import type { TimelineView } from "#lib/timelinePointer.svelte.js";

import { expect, test, vi } from "vitest";

import { audio, clip, project } from "#lib/testProjects.js";
import {
  boundsAmong,
  resizeAudio,
  ROW_HEIGHT_PX,
  TimelinePointer,
} from "#lib/timelinePointer.svelte.js";

vi.mock("#lib/utils.js", () => {
  let id = 0;
  return { newId: () => `id${id++}`, notify: vi.fn() };
});

const HEADER_PX = 50;

/** A timeline whose lanes start at the top left of the screen, 4px to a frame */
function view(p: SequenceProject, selectedIds: string[] = []) {
  const calls = {
    selectClip: [] as [string, string, boolean][],
    select: [] as string[][],
    placed: [] as string[][],
    openAudio: [] as string[],
  };
  const lanes = {
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: () => {},
  } as unknown as HTMLElement;
  const v: TimelineView = {
    project: p,
    pxPerFrame: 4,
    snap: false,
    units: "frames",
    tool: "select",
    selectedIds,
    headerPx: HEADER_PX,
    lyricsRowPx: 30,
    lanes,
    onSelect: (ids) => calls.select.push(ids),
    onSelectClip: (layerId, c, add) => calls.selectClip.push([layerId, c.id, add]),
    onPlaced: (ids) => calls.placed.push(ids),
    onOpenAudio: (c) => calls.openAudio.push(c.id),
  };
  return { pointer: new TimelinePointer(v), calls };
}

/** A pointer event, as much of one as the timeline reads */
const at = (clientX: number, clientY: number, more: Partial<PointerEvent> = {}) =>
  ({
    clientX,
    clientY,
    button: 0,
    pointerId: 1,
    pointerType: "mouse",
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    currentTarget: { setPointerCapture: () => {} },
    stopPropagation: () => {},
    preventDefault: () => {},
    ...more,
  }) as unknown as PointerEvent;

/** The y of the middle of a layer, below the header and the audio lane */
const layerY = (i: number) => HEADER_PX + ROW_HEIGHT_PX * (i + 1) + ROW_HEIGHT_PX / 2;

test("a clip can go between the clips either side of it", () => {
  const items = [audio("b", 50, 10), audio("a", 0, 20), audio("c", 100, 5)];
  expect(boundsAmong(items, "b")).toEqual({ lower: 20, upper: 100 });
  expect(boundsAmong(items, "a")).toEqual({ lower: 0, upper: 50 });
  expect(boundsAmong(items, "c")).toEqual({ lower: 60, upper: Infinity });
});

test("trimming an audio clip's start skips that much of its audio", () => {
  const was = { start: 40, length: 100, offsetSeconds: 1 };
  const bounds = { lower: 30, upper: 200 };
  // 10 frames of 25ms
  expect(resizeAudio(was, "left", 50, bounds, 25)).toEqual({
    start_frame: 50,
    length_frames: 90,
    source_offset_seconds: 1.25,
  });
  // Not into the clip before it
  expect(resizeAudio(was, "left", 0, bounds, 25).start_frame).toBe(30);
  // At least a frame long
  expect(resizeAudio(was, "left", 500, bounds, 25).length_frames).toBe(1);
});

test("an audio clip's end stops at the next clip", () => {
  const was = { start: 40, length: 100, offsetSeconds: 1 };
  const bounds = { lower: 30, upper: 200 };
  expect(resizeAudio(was, "right", 120, bounds, 25)).toEqual({
    start_frame: 40,
    length_frames: 120,
    source_offset_seconds: 1,
  });
  expect(resizeAudio(was, "right", 500, bounds, 25).length_frames).toBe(160);
  expect(resizeAudio(was, "right", -5, bounds, 25).length_frames).toBe(1);
});

test("dragging a clip along its layer moves it, as one change when it's let go", () => {
  const a = clip("a", 10, 5);
  const p = project([a, clip("b", 40, 5)]);
  const { pointer, calls } = view(p);
  pointer.startDrag(at(48, layerY(0)), a);
  expect(pointer.busy).toBe(true);
  pointer.onDragMove(at(88, layerY(0)));
  expect(a.start_frame).toBe(20);
  // Not into the clip after it
  pointer.onDragMove(at(400, layerY(0)));
  expect(a.start_frame).toBe(35);
  pointer.endDrag(at(400, layerY(0)), "L0");
  expect(pointer.busy).toBe(false);
  expect(calls.selectClip).toEqual([]);
});

test("the selection moves with the clip dragged", () => {
  const a = clip("a", 10, 5);
  const b = clip("b", 30, 5);
  const p = project([a], [b]);
  const { pointer } = view(p, ["a", "b"]);
  pointer.startDrag(at(40, layerY(0)), a);
  pointer.onDragMove(at(80, layerY(0)));
  pointer.endDrag(at(80, layerY(0)), "L0");
  expect([a.start_frame, b.start_frame]).toEqual([20, 40]);
});

test("a clip dragged to another layer goes there when it's let go", () => {
  const a = clip("a", 10, 5);
  const p = project([a], []);
  const { pointer, calls } = view(p);
  pointer.startDrag(at(40, layerY(0)), a);
  pointer.onDragMove(at(40, layerY(1)));
  // An outline shows where it'd go, and it stays put until then
  expect(pointer.ghosts).toEqual([{ layerId: "L1", start_frame: 10, length_frames: 5 }]);
  expect(pointer.ghostsFit).toBe(true);
  expect(p.layers[0].clips).toHaveLength(1);
  pointer.endDrag(at(40, layerY(1)), "L0");
  expect(p.layers[0].clips).toHaveLength(0);
  expect(p.layers[1].clips.map((c) => c.start_frame)).toEqual([10]);
  expect(calls.placed).toHaveLength(1);
});

test("a press that barely moves is a click, which selects the clip", () => {
  const a = clip("a", 10, 5);
  const { pointer, calls } = view(project([a]));
  pointer.startDrag(at(40, layerY(0)), a);
  pointer.endDrag(at(41, layerY(0), { shiftKey: true }), "L0");
  expect(a.start_frame).toBe(10);
  expect(calls.selectClip).toEqual([["L0", "a", true]]);
});

test("resizing a clip moves the same end of the others selected", () => {
  const a = clip("a", 10, 5);
  const b = clip("b", 10, 10);
  const { pointer } = view(project([a], [b]), ["a", "b"]);
  pointer.startResize(at(60, layerY(0)), a, "end");
  pointer.onResizeMove(at(80, layerY(0)));
  pointer.endResize();
  expect([a.length_frames, b.length_frames]).toEqual([10, 15]);
});

test("a click on an audio clip opens it, and a drag moves it between its neighbours", () => {
  const a = audio("a", 0, 10);
  const b = audio("b", 20, 10);
  const p = project();
  p.audio_clips = [a, b];
  const { pointer, calls } = view(p);
  pointer.startAudioDrag(at(90, 70), b);
  pointer.onAudioDragMove(at(0, 70));
  pointer.endAudioDrag(at(0, 70));
  expect(b.start_frame).toBe(10);
  expect(calls.openAudio).toEqual([]);

  pointer.startAudioDrag(at(50, 70), b);
  pointer.endAudioDrag(at(51, 70));
  expect(calls.openAudio).toEqual(["b"]);
});

test("a box drawn over the lanes selects the clips it touches", () => {
  const p = project([clip("a", 10, 5)], [clip("b", 10, 5)], [clip("c", 50, 5)]);
  const { pointer, calls } = view(p, ["c"]);
  pointer.startBox(at(0, layerY(0)));
  // Not a box until it's moved a little
  pointer.moveBox(at(1, layerY(0)));
  expect(pointer.boxing?.drawn).toBe(false);
  pointer.moveBox(at(60, layerY(1)));
  expect(pointer.boxing?.drawn).toBe(true);
  expect(calls.select.at(-1)).toEqual(["a", "b"]);

  // The click that ends it isn't a click on the lanes
  pointer.endBox();
  const click = { stopPropagation: vi.fn() } as unknown as MouseEvent;
  pointer.swallowClick(click);
  expect(click.stopPropagation).toHaveBeenCalledOnce();
});

test("Shift adds a box's clips to the selection", () => {
  const p = project([clip("a", 10, 5)], [clip("b", 50, 5)]);
  const { pointer, calls } = view(p, ["b"]);
  pointer.startBox(at(0, layerY(0), { shiftKey: true }));
  pointer.moveBox(at(60, layerY(0)));
  expect(calls.select.at(-1)?.sort()).toEqual(["a", "b"]);
});

test("boxes don't start on the ruler, or with another button", () => {
  const p = project([clip("a", 10, 5)]);
  const { pointer } = view(p);
  pointer.startBox(at(0, 10));
  expect(pointer.boxing).toBeUndefined();
  pointer.startBox(at(0, layerY(0), { button: 2 }));
  expect(pointer.boxing).toBeUndefined();
});
