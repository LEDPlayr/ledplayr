/**
 * Markers split a project into chapters. Baking a project with markers makes a sequence
 * for each chapter too, and a playlist of them, linked to the project, so a show can play
 * an intro once and then repeat a loop: see docs/internals/SequenceEditor.md.
 */
import type { Color } from "#lib/client/index.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { totalFrames } from "#lib/sequenceProject.js";

/** Where a chapter starts, on the timeline's marker lane */
export interface Marker {
  id: string;
  name: string;
  frame: number;
  /** Whether its chapter plays over and over, until it's stopped */
  repeat: boolean;
  /** Otherwise, how many times it plays in a row: once if it isn't said */
  times?: number;
}

/** The frames from one marker up to the next, or to the end */
export interface Chapter {
  name: string;
  /** Its first frame */
  start: number;
  /** The frame after its last */
  end: number;
  repeat: boolean;
  /** How many times it plays in a row, if it doesn't repeat */
  times: number;
  /** The marker it starts at, if it isn't the part before the first */
  markerId?: string;
}

/** What the part before the first marker is called, if there is one */
export const INTRO = "Intro";

/** Markers in the order they come */
export const sortedMarkers = (project: SequenceProject) =>
  [...(project.markers ?? [])].sort((a, b) => a.frame - b.frame);

/**
 * The project's chapters, in order: none if it has no markers. Anything before the first
 * marker plays once, as the intro.
 */
export function chapters(project: SequenceProject): Chapter[] {
  const markers = sortedMarkers(project);
  if (markers.length === 0) return [];
  const end = totalFrames(project);
  const found: Chapter[] = [];
  if (markers[0].frame > 0) {
    found.push({ name: INTRO, start: 0, end: markers[0].frame, repeat: false, times: 1 });
  }
  markers.forEach((marker, i) => {
    const next = markers[i + 1]?.frame ?? end;
    found.push({
      name: marker.name,
      start: marker.frame,
      end: next,
      repeat: marker.repeat,
      times: marker.repeat ? 1 : Math.max(1, Math.round(marker.times ?? 1)),
      markerId: marker.id,
    });
  });
  // Markers on the same frame, or past the end, have nothing to play
  return found.filter((c) => c.end > c.start);
}

/** A chapter's name as part of a filename: no slashes, and something in it */
const safeName = (name: string) => name.replace(/[/\\]/g, "-").trim() || "Chapter";

/**
 * The sequence each chapter is baked as, "Project - Chapter.fseq", with a number after any
 * name that's already been used
 */
export function chapterFilenames(projectName: string, found: Chapter[]): string[] {
  const used = new Set<string>();
  return found.map((chapter) => {
    const base = `${projectName} - ${safeName(chapter.name)}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    used.add(name.toLowerCase());
    return `${name}.fseq`;
  });
}

/** A chapter's frames, from every frame's channels one after another */
export const chapterFrames = (frames: Uint8Array, channelCount: number, chapter: Chapter) =>
  frames.subarray(chapter.start * channelCount, chapter.end * channelCount);

/**
 * How different two frames are, from 0 for the same to 1 for black and white: the
 * average difference of every light's red, green and blue
 */
export function frameDifference(a: Color[], b: Color[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let total = 0;
  a.forEach((c, i) => {
    total += Math.abs(c.r - b[i].r) + Math.abs(c.g - b[i].g) + Math.abs(c.b - b[i].b);
  });
  return total / (a.length * 3 * 255);
}

/**
 * How different a repeating chapter's last frame can be from its first before it's
 * likely to be seen to jump, as it goes round
 */
export const LOOP_JUMP = 0.08;
