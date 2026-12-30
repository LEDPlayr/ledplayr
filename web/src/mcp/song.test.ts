import { expect, it } from "vitest";

import { emptyAudioEnvelope } from "#lib/audioEnvelope.js";
import { analyseSong, SONG_STEP_MS, tempoOf, withEnergy } from "./song.js";

/** A song with a drum on each beat, and more bass on the first of each bar, that's loud
 * for its middle 16 bars of 48 */
function drums(bpm: number, first: number) {
  const beat = 60 / bpm;
  const frames = Math.ceil(((first + 48 * 4 * beat) * 1000) / SONG_STEP_MS);
  const envelope = emptyAudioEnvelope(frames);
  for (let f = 0; f < frames; f++) {
    const beats = ((f * SONG_STEP_MS) / 1000 - first) / beat;
    if (beats < 0) continue;
    const loud = beats >= 64 && beats < 128;
    const hit = Math.exp(-(beats % 1) * 6) * (loud ? 1 : 0.3);
    envelope.bass[f] = hit * (Math.floor(beats) % 4 === 0 ? 1 : 0.5);
    envelope.mid[f] = loud ? 0.8 : 0.1;
    envelope.treble[f] = hit * 0.3;
  }
  return { envelope, duration: (frames * SONG_STEP_MS) / 1000, beat };
}

it.each([80, 100, 128, 150])("finds the beats of a song at %i a minute", (bpm) => {
  const { envelope, duration, beat } = drums(bpm, 0.35);
  const song = analyseSong(envelope, duration);
  expect(song.bpm).toBeCloseTo(bpm, 0);
  expect(song.beats.length).toBeGreaterThan(180);
  for (const b of song.beats) {
    const off = (b - 0.35) / beat;
    expect(Math.abs(off - Math.round(off)) * beat).toBeLessThan(0.03);
  }
  // Each bar starts on the beat with the most bass
  for (const b of song.downbeats) {
    expect(Math.round((b - 0.35) / beat) % 4).toBe(0);
  }
});

it("splits a song where the sound changes, and says which parts are alike", () => {
  const { envelope, duration, beat } = drums(120, 0);
  const { sections } = analyseSong(envelope, duration);
  expect(sections.map((s) => s.label)).toEqual(["A", "B", "A"]);
  expect(sections[1].start).toBeCloseTo(64 * beat, 1);
  expect(sections[1].end).toBeCloseTo(128 * beat, 1);
  expect(sections[1].energy).toBe(1);
  expect(sections[0].energy).toBeLessThan(0.5);
});

it("uses beats that are already known", () => {
  const { envelope, duration } = drums(120, 0);
  const known = { beats: [1, 2, 3, 4], downbeats: [1, 3] };
  expect(analyseSong(envelope, duration, known)).toMatchObject({ ...known, bpm: 60 });
});

it("finds no beat in silence", () => {
  const song = analyseSong(emptyAudioEnvelope(1000), 10);
  expect(song).toMatchObject({ bpm: 0, beats: [], downbeats: [] });
  expect(song.sections).toHaveLength(1);
});

it("copes with a sound too short to have a beat", () => {
  expect(analyseSong(emptyAudioEnvelope(3), 0.03).beats).toEqual([]);
});

it("ignores a gap when working out the tempo", () => {
  expect(tempoOf([0, 0.5, 1, 1.5, 6, 6.5, 7])).toBe(120);
});

it("measures sections found by something else", () => {
  const { envelope } = drums(120, 0);
  const [quiet, loud] = withEnergy(envelope, [
    { start: 0, end: 30, label: "verse" },
    { start: 33, end: 60, label: "chorus" },
  ]);
  expect(loud).toMatchObject({ label: "chorus", energy: 1 });
  expect(quiet.energy).toBeLessThan(0.5);
});
