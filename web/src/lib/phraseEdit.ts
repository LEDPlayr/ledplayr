/**
 * Copying, pasting, duplicating and deleting lyrics phrases, alongside clips: see
 * `clipEdit.ts`. A phrase's words and their mouth shapes go with it.
 */
import type { Phrase, Timed } from "#lib/lipSync.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { shiftPhrase } from "#lib/lipSync.js";
import { newId } from "#lib/utils.js";

/** Copied phrases: `track` counts down from the top lyrics track copied */
export type CopiedPhrases = { track: number; phrase: Phrase }[];

/** Phrases to add, and the lyrics tracks they go on */
export type PhrasePlacement = { trackId: string; phrase: Phrase }[];

/** The phrases in `ids`, with the tracks they're on */
export function phrasesWithIds(project: SequenceProject, ids: string[]) {
  return project.lyrics.flatMap((track, index) =>
    track.phrases.filter((p) => ids.includes(p.id)).map((phrase) => ({ index, phrase })),
  );
}

/** Copies of the phrases in `ids`, starting `from` frames earlier */
export function copyPhrases(
  project: SequenceProject,
  ids: string[],
  from: number,
): { phrases: CopiedPhrases; spellings: Record<string, string> } {
  const picked = phrasesWithIds(project, ids);
  const top = Math.min(...picked.map((p) => p.index));
  const phrases = picked.map(({ index, phrase }) => {
    const copy = JSON.parse(JSON.stringify(phrase)) as Phrase;
    shiftPhrase(copy, -from);
    return { track: index - top, phrase: copy };
  });

  // The sounds-like spellings of their words, so they're sung the same wherever they go
  const words = new Set(picked.flatMap((p) => p.phrase.words.map((w) => w.text.toLowerCase())));
  const spellings: Record<string, string> = {};
  for (const { index } of picked) {
    for (const [word, spelling] of Object.entries(project.lyrics[index].spellings)) {
      if (words.has(word.toLowerCase())) spellings[word] = spelling;
    }
  }
  return { phrases, spellings };
}

/** A phrase at another frame rate: its frames, and its words' and shapes', `scale` times as long */
export function scalePhrase(phrase: Phrase, scale: number): Phrase {
  if (scale === 1) return phrase;
  const scaled = <T extends Timed>(t: T): T => ({
    ...t,
    start_frame: Math.round(t.start_frame * scale),
    length_frames: Math.max(1, Math.round(t.length_frames * scale)),
  });
  return {
    ...scaled(phrase),
    words: phrase.words.map((w) => ({ ...scaled(w), shapes: w.shapes.map(scaled) })),
  };
}

const overlaps = (a: Timed, b: Timed) =>
  a.start_frame < b.start_frame + b.length_frames &&
  b.start_frame < a.start_frame + a.length_frames;

/**
 * Where copied phrases would go, with the top one on the lyrics track at `trackIndex` and
 * the copy's start at `frame`. Nothing is moved to make room: if one would overlap a
 * phrase, or there aren't enough lyrics tracks, it says why instead.
 */
export function placePhrases(
  project: SequenceProject,
  copied: CopiedPhrases,
  scale: number,
  trackIndex: number,
  frame: number,
  makeId: () => string = newId,
): { placement: PhrasePlacement } | { error: string } {
  const placement: PhrasePlacement = [];
  for (const { track, phrase } of copied) {
    const target = project.lyrics[trackIndex + track];
    if (!target) {
      return {
        error:
          project.lyrics.length === 0
            ? "Add a lyrics track to paste the words into"
            : "There aren't enough lyrics tracks below for all of the words",
      };
    }
    const placed = { ...scalePhrase(JSON.parse(JSON.stringify(phrase)) as Phrase, scale) };
    shiftPhrase(placed, frame);
    placed.id = makeId();
    if (placed.start_frame < 0) return { error: "A phrase would start before the beginning" };
    const taken = [
      ...target.phrases,
      ...placement.filter((p) => p.trackId === target.id).map((p) => p.phrase),
    ];
    if (taken.some((p) => overlaps(p, placed))) {
      return { error: `There isn't room on ${target.name}: it would overlap a phrase` };
    }
    placement.push({ trackId: target.id, phrase: placed });
  }
  return { placement };
}

/**
 * Adds the phrases, in order along their tracks, with any spellings their tracks don't
 * already have. Returns their ids.
 */
export function addPhrases(
  project: SequenceProject,
  placement: PhrasePlacement,
  spellings: Record<string, string> = {},
): string[] {
  for (const { trackId, phrase } of placement) {
    const track = project.lyrics.find((t) => t.id === trackId);
    if (!track) continue;
    track.phrases = [...track.phrases, phrase].sort((a, b) => a.start_frame - b.start_frame);
    track.spellings = { ...spellings, ...track.spellings };
  }
  return placement.map((p) => p.phrase.id);
}

export function removePhrases(project: SequenceProject, ids: string[]) {
  for (const track of project.lyrics) {
    if (track.phrases.some((p) => ids.includes(p.id))) {
      track.phrases = track.phrases.filter((p) => !ids.includes(p.id));
    }
  }
}
