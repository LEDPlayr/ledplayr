/**
 * What a preview of a project fetches before it can draw it: patterns from the server,
 * frames of imported sequences, and pictures. Each is fetched again only when what it
 * needs changes, not on every edit, so dragging a clip doesn't ask the server for anything.
 */
import type { AudioEnvelope } from "#lib/audioEnvelope.js";
import type { LayoutIndex } from "#lib/layout.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { untrack } from "svelte";

import { emptyAudioEnvelope, loadProjectAudioEnvelope } from "#lib/audioEnvelope.js";
import { importedSpans, loadSpans } from "#lib/importedFrames.js";
import { loadPatterns, patternsWanted } from "#lib/patterns.js";
import { loadPictures, picturesIn } from "#lib/pictureEffect.js";
import { totalFrames } from "#lib/sequenceProject.js";
import { notify } from "#lib/utils.js";

/** What each loader needs, as strings that only change when that does */
export function previewKeys(project: SequenceProject, index: LayoutIndex) {
  return {
    patterns: JSON.stringify(patternsWanted(project, index)),
    imported: JSON.stringify({
      spans: importedSpans(project),
      stepTimeMs: project.step_time_ms,
      revision: index.layout.revision,
    }),
    pictures: JSON.stringify(picturesIn(project).sort()),
  };
}

/** Fetches what a project shows as it changes. Called as a component starts. */
export function loadPreviewData(
  project: () => SequenceProject | undefined,
  index: () => LayoutIndex | undefined,
) {
  const keys = $derived.by(() => {
    const p = project();
    const i = index();
    return p && i ? previewKeys(p, i) : undefined;
  });
  const patterns = $derived(keys?.patterns);
  const imported = $derived(keys?.imported);
  const pictures = $derived(keys?.pictures);

  $effect(() => {
    if (patterns) void loadPatterns(JSON.parse(patterns));
  });

  $effect(() => {
    if (!imported) return;
    const { spans, stepTimeMs } = JSON.parse(imported);
    const i = untrack(index);
    if (i) void loadSpans(spans, stepTimeMs, i);
  });

  $effect(() => {
    if (pictures) void loadPictures(JSON.parse(pictures));
  });
}

/** What the audio-reactive effects need, as a string that only changes when that does */
export function audioKey(project: SequenceProject): string {
  return JSON.stringify([
    project.step_time_ms,
    project.audio_clips.map((c) => [
      c.file,
      c.start_frame,
      c.length_frames,
      c.source_offset_seconds,
    ]),
  ]);
}

/**
 * How loud the audio is on each frame, for the audio-reactive effects. Gaps between
 * clips are silent. Only the latest analysis is kept: trim a clip twice quickly, and the
 * first, slower one finishing last doesn't replace the second.
 */
export class AudioEnvelopeLoader {
  current: AudioEnvelope = $state.raw(emptyAudioEnvelope(1));
  #latest = 0;

  /** Analyses `project`'s audio clips, replacing whatever's being analysed */
  async load(project: SequenceProject | undefined): Promise<void> {
    const run = ++this.#latest;
    if (!project || project.audio_clips.length === 0) {
      this.current = emptyAudioEnvelope(project ? totalFrames(project) : 1);
      return;
    }
    const frames = totalFrames(project);
    try {
      const envelope = await loadProjectAudioEnvelope(
        project.audio_clips,
        project.step_time_ms,
        frames,
      );
      if (run === this.#latest) this.current = envelope;
    } catch (err) {
      if (run !== this.#latest) return;
      notify(`Failed to analyse audio: ${err}`, "error");
      this.current = emptyAudioEnvelope(frames);
    }
  }
}

/**
 * Keeps an AudioEnvelopeLoader up to date with `project`, analysing again when the
 * audio clips or the frame rate change, rather than on every edit. Called as a
 * component starts.
 */
export function loadAudioEnvelope(
  project: () => SequenceProject | undefined,
): AudioEnvelopeLoader {
  const loader = new AudioEnvelopeLoader();
  const key = $derived.by(() => {
    const p = project();
    return p && audioKey(p);
  });
  $effect(() => {
    void key;
    void loader.load(
      untrack(() => {
        const p = project();
        return p && $state.snapshot(p);
      }),
    );
  });
  return loader;
}
