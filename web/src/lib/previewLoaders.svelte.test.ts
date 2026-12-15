import type { AudioEnvelope } from "#lib/audioEnvelope.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { expect, test, vi } from "vitest";

import { emptyAudioEnvelope, loadProjectAudioEnvelope } from "#lib/audioEnvelope.js";
import { AudioEnvelopeLoader, audioKey } from "#lib/previewLoaders.svelte.js";
import { audio, project } from "#lib/testProjects.js";

vi.mock("#lib/audioEnvelope.js", async (original) => ({
  ...(await original<typeof import("#lib/audioEnvelope.js")>()),
  loadProjectAudioEnvelope: vi.fn(),
}));
vi.mock("#lib/utils.js", () => ({ notify: vi.fn() }));

/** A project with one audio clip, `length` frames long */
function withClip(length: number): SequenceProject {
  return { ...project(), audio_clips: [audio("a", 0, length)] };
}

/** Analyses that finish when the test says */
function stubAnalysis() {
  const finish: Array<(env: AudioEnvelope) => void> = [];
  vi.mocked(loadProjectAudioEnvelope).mockImplementation(
    () => new Promise((resolve) => finish.push(resolve)),
  );
  return finish;
}

test("an older analysis finishing last doesn't replace a newer one", async () => {
  const finish = stubAnalysis();
  const loader = new AudioEnvelopeLoader();
  const first = loader.load(withClip(100));
  // Trimmed, before the first analysis is done
  const second = loader.load(withClip(50));

  const newer = emptyAudioEnvelope(50);
  finish[1](newer);
  await second;
  finish[0](emptyAudioEnvelope(100));
  await first;
  expect(loader.current).toBe(newer);
});

test("removing the audio isn't undone by an analysis still running", async () => {
  const finish = stubAnalysis();
  const loader = new AudioEnvelopeLoader();
  const first = loader.load(withClip(100));
  await loader.load({ ...withClip(100), audio_clips: [] });
  const silent = loader.current;

  finish[0](emptyAudioEnvelope(100));
  await first;
  expect(loader.current).toBe(silent);
});

test("only the audio and frame rate change what's analysed", () => {
  const p = withClip(100);
  expect(audioKey({ ...p, name: "Renamed" })).toBe(audioKey(p));
  expect(audioKey(withClip(50))).not.toBe(audioKey(p));
  expect(audioKey({ ...p, step_time_ms: 50 })).not.toBe(audioKey(p));
});
