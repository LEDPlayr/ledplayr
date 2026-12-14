import type { LyricsTrack, Phrase } from "#lib/lipSync.js";
import type { Clip, SequenceProject } from "#lib/sequenceProject.js";

import { expect, test, vi } from "vitest";

import { copyClips, duplicateClips, placeBoard, shiftClips } from "#lib/clipEdit.js";
import { addPhrases, removePhrases, scalePhrase } from "#lib/phraseEdit.js";

vi.mock("#lib/utils.js", () => ({ newId: () => "made" }));

/** A phrase of one word, "la", with one mouth shape */
const phrase = (id: string, start: number, length: number, text = "la"): Phrase => ({
  id,
  text,
  start_frame: start,
  length_frames: length,
  words: [
    {
      text,
      start_frame: start,
      length_frames: length,
      shapes: [{ shape: "AI", start_frame: start, length_frames: length }],
    },
  ],
});
const track = (id: string, phrases: Phrase[], spellings = {}): LyricsTrack => ({
  id,
  name: id,
  phrases,
  spellings,
});
const clip = (id: string, start: number, length: number): Clip => ({
  id,
  start_frame: start,
  length_frames: length,
  speed: 1,
  effect: {
    kind: "effect",
    effect: "solid",
    dimension: "any",
    params: {},
    projection_scene: null,
  },
});

function project(): SequenceProject {
  return {
    version: 3,
    name: "Test",
    step_time_ms: 25,
    duration_frames: 0,
    audio_clips: [],
    lyrics: [
      track("Lead", [phrase("p1", 20, 10, "chilli"), phrase("p2", 60, 10)], {
        chilli: "chilly",
      }),
      track("Backing", [phrase("p3", 100, 10)]),
    ],
    layers: [
      {
        id: "L0",
        target: { type: "all" },
        blend_mode: "normal",
        opacity: 100,
        clips: [clip("c1", 40, 20)],
      },
    ],
  };
}

function ids() {
  let n = 0;
  return () => `new${++n}`;
}

const spans = (t: LyricsTrack) =>
  t.phrases.map((p) => `${p.id}@${p.start_frame}+${p.length_frames}`);

test("phrases are copied with clips, from the earliest of either", () => {
  const board = copyClips(project(), ["p1", "c1"])!;
  expect(board.clips.map((c) => [c.layer, c.clip.start_frame])).toEqual([[0, 20]]);
  expect(board.phrases?.map((p) => [p.track, p.phrase.start_frame])).toEqual([[0, 0]]);
  // Its words and shapes come with it, from the same start
  expect(board.phrases?.[0].phrase.words[0].shapes[0].start_frame).toBe(0);
  // And how its words are sung
  expect(board.spellings).toEqual({ chilli: "chilly" });

  // Phrases alone are enough to copy
  expect(copyClips(project(), ["p3"])?.clips).toEqual([]);
  expect(copyClips(project(), ["nothing"])).toBeUndefined();
});

test("pasted phrases go on the track picked, at the frame, keeping their gaps", () => {
  const p = project();
  const board = copyClips(p, ["p1", "p2"])!;
  const pasted = placeBoard(p, board, { layer: 0, track: 1, frame: 200 }, ids());
  expect("error" in pasted).toBe(false);
  if ("error" in pasted) return;
  addPhrases(p, pasted.phrases, board.spellings);
  expect(spans(p.lyrics[1])).toEqual(["p3@100+10", "new1@200+10", "new2@240+10"]);
  expect(p.lyrics[1].phrases[1].words[0].shapes[0].start_frame).toBe(200);
  // The words are sung as they were where they came from
  expect(p.lyrics[1].spellings).toEqual({ chilli: "chilly" });
});

test("a track's own spellings stay when phrases are pasted into it", () => {
  const p = project();
  p.lyrics[1].spellings = { chilli: "chili" };
  addPhrases(p, [{ trackId: "Backing", phrase: phrase("x", 0, 5, "chilli") }], {
    chilli: "chilly",
  });
  expect(p.lyrics[1].spellings).toEqual({ chilli: "chili" });
});

test("nothing is pasted over a phrase, below the last track, or with no tracks", () => {
  const p = project();
  const board = copyClips(p, ["p1"])!;
  expect(placeBoard(p, board, { layer: 0, track: 0, frame: 65 })).toEqual({
    error: "There isn't room on Lead: it would overlap a phrase",
  });
  const two = copyClips(p, ["p2", "p3"])!;
  expect(placeBoard(p, two, { layer: 0, track: 1, frame: 300 })).toEqual({
    error: "There aren't enough lyrics tracks below for all of the words",
  });
  p.lyrics = [];
  expect(placeBoard(p, board, { layer: 0, track: 0, frame: 300 })).toEqual({
    error: "Add a lyrics track to paste the words into",
  });
});

test("pasted into a project at another frame rate, phrases keep their timing", () => {
  const scaled = scalePhrase(phrase("p", 10, 10), 2);
  expect([scaled.start_frame, scaled.length_frames]).toEqual([20, 20]);
  expect(scaled.words[0].shapes[0]).toMatchObject({ start_frame: 20, length_frames: 20 });
});

test("duplicating puts phrases and clips straight after them all", () => {
  const p = project();
  const result = duplicateClips(p, ["c1", "p2"], ids());
  if ("error" in result) throw new Error(result.error);
  // c1 is 40-60 and p2 60-70, so the copies start at 70
  expect(result.placement.map((c) => [c.layerId, c.clip.start_frame])).toEqual([["L0", 70]]);
  expect(result.phrases.map((c) => [c.trackId, c.phrase.start_frame])).toEqual([["Lead", 90]]);
});

test("dragging clips leaves selected phrases where they are", () => {
  const result = shiftClips(project(), ["c1", "p1"], 0, 100, true, ids());
  if ("error" in result) throw new Error(result.error);
  expect(result.placement.map((c) => c.clip.start_frame)).toEqual([140]);
});

test("removing phrases takes them from whichever track they're on", () => {
  const p = project();
  removePhrases(p, ["p2", "p3"]);
  expect(p.lyrics.map(spans)).toEqual([["p1@20+10"], []]);
});
