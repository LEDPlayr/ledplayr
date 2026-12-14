/**
 * Copying, pasting, duplicating and deleting clips on the sequence editor's timeline, and
 * lyrics phrases with them (see `phraseEdit.ts`). See docs/internals/SequenceEditor.md.
 */
import type { CopiedPhrases, PhrasePlacement } from "#lib/phraseEdit.js";
import type { Clip, SequenceProject } from "#lib/sequenceProject.js";

import { copyPhrases, phrasesWithIds, placePhrases } from "#lib/phraseEdit.js";
import { rescaleTransitions } from "#lib/transitions.js";
import { newId } from "#lib/utils.js";

/**
 * Clips, and lyrics phrases, that have been copied. Each is placed relative to the first:
 * `layer` counts down from the top layer copied, and starts count from the earliest start
 * of anything copied.
 */
export interface ClipBoard {
  /** The frames are this long, so they can be pasted into a project at another rate */
  step_time_ms: number;
  clips: { layer: number; clip: Clip }[];
  /** `track` counts down from the top lyrics track copied */
  phrases?: CopiedPhrases;
  /** The sounds-like spellings of the phrases' words */
  spellings?: Record<string, string>;
}

/** Clips to add, and the layers they go on */
export type Placement = { layerId: string; clip: Clip }[];

/** The clips with these ids, with the layers they're on */
function clipsWithIds(project: SequenceProject, ids: string[]) {
  return project.layers.flatMap((layer, index) =>
    layer.clips.filter((c) => ids.includes(c.id)).map((clip) => ({ index, clip })),
  );
}

/**
 * The clips and phrases in `ids`, wherever they are, or `undefined` if there aren't any.
 * Copied from a plain project, as a `$state` can't be cloned.
 */
export function copyClips(project: SequenceProject, ids: string[]): ClipBoard | undefined {
  const picked = clipsWithIds(project, ids);
  const phrases = phrasesWithIds(project, ids);
  if (picked.length === 0 && phrases.length === 0) return undefined;

  const top = Math.min(...picked.map((p) => p.index));
  const start = Math.min(
    ...picked.map((p) => p.clip.start_frame),
    ...phrases.map((p) => p.phrase.start_frame),
  );
  return {
    step_time_ms: project.step_time_ms,
    clips: picked.map(({ index, clip }) => ({
      layer: index - top,
      clip: { ...structuredClone(clip), start_frame: clip.start_frame - start },
    })),
    ...(phrases.length > 0 ? copyPhrases(project, ids, start) : {}),
  };
}

/** Everything to add for a paste: clips on layers, and phrases on lyrics tracks */
export interface Pasted {
  placement: Placement;
  phrases: PhrasePlacement;
}

/**
 * Where everything on `board` would go: its top clip on the layer at `layer`, its top
 * phrase on the lyrics track at `track`, and its start at `frame`. All of it fits, or it
 * says why not.
 */
export function placeBoard(
  project: SequenceProject,
  board: ClipBoard,
  at: { layer: number; track: number; frame: number },
  makeId: () => string = newId,
): Pasted | { error: string } {
  const clips =
    board.clips.length > 0
      ? placeClips(project, board, at.layer, at.frame, makeId)
      : { placement: [] };
  if ("error" in clips) return clips;
  const scale = board.step_time_ms / project.step_time_ms;
  const phrases = placePhrases(project, board.phrases ?? [], scale, at.track, at.frame, makeId);
  if ("error" in phrases) return phrases;
  return { placement: clips.placement, phrases: phrases.placement };
}

const overlaps = (a: Clip, start: number, length: number) =>
  start < a.start_frame + a.length_frames && a.start_frame < start + length;

/**
 * Where `board`'s clips would go, with the top one on the layer at `layerIndex` and the
 * earliest starting at `frame`. Nothing is moved to make room: if one would overlap a
 * clip or there aren't enough layers, it says why instead.
 */
export function placeClips(
  project: SequenceProject,
  board: ClipBoard,
  layerIndex: number,
  frame: number,
  makeId: () => string = newId,
): { placement: Placement } | { error: string } {
  const scale = board.step_time_ms / project.step_time_ms;
  const placement: Placement = [];

  for (const { layer, clip } of board.clips) {
    if (layerIndex + layer < 0) return { error: "There aren't any layers above the top one" };
    const target = project.layers[layerIndex + layer];
    if (!target) {
      return { error: "There aren't enough layers below for all of the clips" };
    }
    const start = frame + Math.round(clip.start_frame * scale);
    const length = Math.max(1, Math.round(clip.length_frames * scale));
    if (start < 0) return { error: "A clip would start before the beginning" };
    const taken = [
      ...target.clips,
      ...placement.filter((p) => p.layerId === target.id).map((p) => p.clip),
    ];
    if (taken.some((c) => overlaps(c, start, length))) {
      return {
        error: `There isn't room on layer ${layerIndex + layer + 1}: it would overlap a clip`,
      };
    }
    placement.push({
      layerId: target.id,
      clip: rescaleTransitions(
        { ...structuredClone(clip), id: makeId(), start_frame: start, length_frames: length },
        scale,
      ),
    });
  }

  return { placement };
}

/**
 * Where copies of the clips and phrases in `ids` would go: straight after them, on the
 * same layers and lyrics tracks
 */
export function duplicateClips(
  project: SequenceProject,
  ids: string[],
  makeId: () => string = newId,
): Pasted | { error: string } {
  const board = copyClips(project, ids);
  if (!board) return { error: "Nothing is selected" };

  const clips = clipsWithIds(project, ids);
  const phrases = phrasesWithIds(project, ids);
  const end = Math.max(
    ...clips.map(({ clip }) => clip.start_frame + clip.length_frames),
    ...phrases.map(({ phrase }) => phrase.start_frame + phrase.length_frames),
  );
  return placeBoard(
    project,
    board,
    {
      layer: Math.max(0, Math.min(...clips.map((c) => c.index))),
      track: Math.max(0, Math.min(...phrases.map((p) => p.index))),
      frame: end,
    },
    makeId,
  );
}

/**
 * Where the clips in `ids` would go, moved `layers` layers down and `frames` frames on.
 * Moved, they keep their ids and don't get in their own way. Copied, the copies have new
 * ids and mustn't overlap the clips they're copies of.
 */
export function shiftClips(
  project: SequenceProject,
  ids: string[],
  layers: number,
  frames: number,
  copy: boolean,
  makeId: () => string = newId,
): { placement: Placement } | { error: string } {
  // Only clips are dragged between layers
  ids = clipsWithIds(project, ids).map((p) => p.clip.id);
  const board = copyClips(project, ids);
  if (!board) return { error: "Nothing is selected" };

  const top = project.layers.findIndex((l) => l.clips.some((c) => ids.includes(c.id)));
  const earliest = Math.min(
    ...project.layers.flatMap((l) =>
      l.clips.filter((c) => ids.includes(c.id)).map((c) => c.start_frame),
    ),
  );
  if (copy) return placeClips(project, board, top + layers, earliest + frames, makeId);

  // Without the clips being moved, which keep their ids
  const rest = {
    ...project,
    layers: project.layers.map((l) => ({
      ...l,
      clips: l.clips.filter((c) => !ids.includes(c.id)),
    })),
  };
  const kept = board.clips.map((c) => c.clip.id);
  return placeClips(rest, board, top + layers, earliest + frames, () => kept.shift()!);
}

/** Adds the clips, returning their ids */
export function addClips(project: SequenceProject, placement: Placement): string[] {
  for (const { layerId, clip } of placement) {
    project.layers.find((l) => l.id === layerId)?.clips.push(clip);
  }
  return placement.map((p) => p.clip.id);
}

export function removeClips(project: SequenceProject, ids: string[]) {
  for (const layer of project.layers) {
    if (layer.clips.some((c) => ids.includes(c.id))) {
      layer.clips = layer.clips.filter((c) => !ids.includes(c.id));
    }
  }
}

// In the browser rather than on the system clipboard, which a page only gets over HTTPS.
// It's shared by every tab on the same LEDPlayr, so clips can go between projects.
const STORAGE_KEY = "ledplayr.clipboard";

export function saveClipBoard(board: ClipBoard) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(board));
}

export function loadClipBoard(): ClipBoard | undefined {
  try {
    const board = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as ClipBoard | null;
    const valid =
      board &&
      typeof board.step_time_ms === "number" &&
      Array.isArray(board.clips) &&
      (board.clips.length > 0 || (board.phrases?.length ?? 0) > 0);
    return valid ? board : undefined;
  } catch {
    return undefined;
  }
}
