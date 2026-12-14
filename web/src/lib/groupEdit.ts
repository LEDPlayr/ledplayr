/**
 * Changing the selected clips together: moving them along their own layers, moving the
 * same end of each, lining their ends up with the playhead, and duplicating a layer.
 * Clips on a layer never overlap, so each change goes only as far as all of them can.
 */
import type { Clip, Layer, SequenceProject } from "#lib/sequenceProject.js";

import { isImported } from "#lib/sequenceProject.js";
import { newId } from "#lib/utils.js";

export type Edge = "start" | "end";

/** How far, in frames, something can go back (`min`, 0 or less) and on (`max`) */
export interface Range {
  min: number;
  max: number;
}

const end = (c: Clip) => c.start_frame + c.length_frames;
const byStart = (clips: Clip[]) => [...clips].sort((a, b) => a.start_frame - b.start_frame);

/** How far the clips in `ids` can move together along their own layers */
export function moveRange(layers: Layer[], ids: string[]): Range {
  let min = -Infinity;
  let max = Infinity;
  for (const layer of layers) {
    const sorted = byStart(layer.clips);
    sorted.forEach((clip, i) => {
      if (!ids.includes(clip.id)) return;
      // The nearest clips either side that aren't moving with it
      const before = sorted.slice(0, i).findLast((c) => !ids.includes(c.id));
      const after = sorted.slice(i + 1).find((c) => !ids.includes(c.id));
      min = Math.max(min, (before ? end(before) : 0) - clip.start_frame);
      if (after) max = Math.min(max, after.start_frame - end(clip));
    });
  }
  return { min: Math.min(0, min), max: Math.max(0, max) };
}

/** How far the same end of every clip in `ids` can move together */
export function edgeRange(layers: Layer[], ids: string[], edge: Edge): Range {
  let min = -Infinity;
  let max = Infinity;
  for (const layer of layers) {
    const sorted = byStart(layer.clips);
    sorted.forEach((clip, i) => {
      if (!ids.includes(clip.id)) return;
      if (edge === "start") {
        // Back to the clip before, which keeps its start, and on until it's a frame long
        min = Math.max(min, (i > 0 ? end(sorted[i - 1]) : 0) - clip.start_frame);
        max = Math.min(max, clip.length_frames - 1);
      } else {
        min = Math.max(min, 1 - clip.length_frames);
        const next = sorted[i + 1];
        if (next) max = Math.min(max, next.start_frame - end(clip));
      }
    });
  }
  return { min: Math.min(0, min), max: Math.max(0, max) };
}

export const clamp = ({ min, max }: Range, frames: number) =>
  Math.max(min, Math.min(max, frames));

/** A clip as it was before a change, to change it from */
export interface Before {
  start: number;
  length: number;
  /** Where an imported clip started in its sequence */
  offsetMs: number;
}

export const before = (clip: Clip): Before => ({
  start: clip.start_frame,
  length: clip.length_frames,
  offsetMs: isImported(clip.effect) ? clip.effect.offset_ms : 0,
});

/**
 * Moves one end of `clip` `frames` on from where it was. An imported clip keeps showing
 * the same frames where it still covers them.
 */
export function moveEdge(
  clip: Clip,
  was: Before,
  edge: Edge,
  frames: number,
  stepTimeMs: number,
) {
  if (edge === "end") {
    clip.length_frames = was.length + frames;
    return;
  }
  clip.start_frame = was.start + frames;
  clip.length_frames = was.length - frames;
  if (isImported(clip.effect)) {
    clip.effect.offset_ms = was.offsetMs + frames * stepTimeMs * clip.speed;
  }
}

export interface Aligned {
  /** How many clips moved */
  moved: number;
  /** Ones that would have no length left, as the playhead is past their other end */
  tooShort: number;
  /** Ones that would overlap another clip */
  blocked: number;
}

/**
 * Starts or ends each clip in `ids` at `frame`, changing how long it is. Clips that
 * can't are left as they were, and counted.
 */
export function alignToFrame(
  layers: Layer[],
  ids: string[],
  frame: number,
  edge: Edge,
  stepTimeMs: number,
): Aligned {
  const result: Aligned = { moved: 0, tooShort: 0, blocked: 0 };
  for (const layer of layers) {
    for (const clip of layer.clips) {
      if (!ids.includes(clip.id)) continue;
      const [from, to] = edge === "start" ? [frame, end(clip)] : [clip.start_frame, frame];
      if (from === clip.start_frame && to === end(clip)) continue;
      if (to - from < 1) {
        result.tooShort++;
        continue;
      }
      const overlaps = layer.clips.some(
        (other) => other !== clip && other.start_frame < to && from < end(other),
      );
      if (overlaps) {
        result.blocked++;
        continue;
      }
      const frames = edge === "start" ? from - clip.start_frame : to - end(clip);
      moveEdge(clip, before(clip), edge, frames, stepTimeMs);
      result.moved++;
    }
  }
  return result;
}

/** What to say once clips have been lined up with the playhead */
export function describeAligned({ moved, tooShort, blocked }: Aligned, edge: Edge): string {
  const clips = (n: number) => `${n} clip${n === 1 ? "" : "s"}`;
  const done =
    moved > 0
      ? `${edge === "start" ? "Started" : "Ended"} ${clips(moved)} at the playhead.`
      : "Nothing changed.";
  const why = [
    tooShort &&
      `${clips(tooShort)} ${edge === "start" ? "end before" : "start after"} the playhead`,
    blocked && `${clips(blocked)} would overlap another clip`,
  ].filter(Boolean);
  return why.length ? `${done} Left alone: ${why.join(", and ")}.` : done;
}

/** A copy of the layer, straight below it, with its clips. Returns the copy's id. */
export function duplicateLayer(
  project: SequenceProject,
  layerId: string,
  makeId: () => string = newId,
): string | undefined {
  const index = project.layers.findIndex((l) => l.id === layerId);
  if (index < 0) return undefined;
  // Through JSON, as the project is, since structuredClone can't copy the editor's
  // reactive project
  const original = JSON.parse(JSON.stringify(project.layers[index])) as Layer;
  const copy = {
    ...original,
    id: makeId(),
    clips: original.clips.map((c) => ({ ...c, id: makeId() })),
  };
  project.layers.splice(index + 1, 0, copy);
  return copy.id;
}
