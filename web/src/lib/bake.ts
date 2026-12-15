import type { Color, Scene } from "#lib/client/index.js";
import type { LayoutIndex } from "#lib/layout.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { get } from "svelte/store";

import { message } from "#lib/api.js";
import { emptyAudioEnvelope, loadProjectAudioEnvelope } from "#lib/audioEnvelope.js";
import { renderMixdown } from "#lib/audioMixdown.js";
import { chapterFilenames, chapterFrames, chapters } from "#lib/chapters.js";
import {
  bakeSequence,
  fileUpload,
  getSequenceMeta,
  setProjectPlaylist,
} from "#lib/client/index.js";
import { loadImportedFrames } from "#lib/importedFrames.js";
import { loadProjectPatterns } from "#lib/patterns.js";
import { loadProjectPictures } from "#lib/pictureEffect.js";
import { projectFingerprint } from "#lib/projectFingerprint.js";
import { composite } from "#lib/sequenceCompositor.js";
import { isImported, totalFrames } from "#lib/sequenceProject.js";
import { patterns as patternStore } from "#lib/stores.js";

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/** Effects only produce RGB. Single-channel lights get the brightest of the
 * three, and any channels after the first three stay off. */
function colorToChannels(c: Color, channels: number): number[] {
  const rgb = [clampByte(c.r), clampByte(c.g), clampByte(c.b)];
  return channels === 1 ? [Math.max(...rgb)] : rgb.slice(0, channels);
}

/** What a bake made, besides the sequence */
export interface Baked {
  error?: string;
  /** The playlist of its chapters, if it has any */
  playlist?: string;
  /** How many chapters it has */
  chapters: number;
  /** The sequences it baked: the whole project's, then its chapters' */
  sequences: string[];
}

/**
 * Render every frame of `project` client-side (the same `composite()` the
 * live preview uses) into a raw channel byte buffer, then upload it to the
 * bake endpoint to be packaged into a playable `.fseq`. This is a headless,
 * as-fast-as-possible loop, not real-time - it can take a few seconds for a
 * long sequence.
 *
 * A project with markers also has a sequence baked for each chapter, from the same
 * frames, and a playlist of them that's kept up to date.
 */
export async function bakeProject(
  project: SequenceProject,
  index: LayoutIndex,
  scenesByName: Record<string, Scene>,
  filename: string,
  onProgress: (fraction: number) => void = () => {},
): Promise<Baked> {
  await loadProjectPatterns(project, index);
  await loadImportedFrames(project, index, (done) => onProgress(done / 2));
  await loadProjectPictures(project);
  const patterns = get(patternStore);

  const frameCount = totalFrames(project);
  // As it's baked, which may not be as it was saved
  const fingerprint = projectFingerprint(project);
  const found = chapters(project);
  const chapterNames = chapterFilenames(project.name, found);
  // Channels for each light, in the order the compositor returns them
  const channels = index.layout.models.flatMap((m) =>
    Array<number>(m.nodes.length).fill(m.channels_per_node),
  );
  const channelCount = channels.reduce((sum, c) => sum + c, 0);

  const audioEnvelope =
    project.audio_clips.length > 0
      ? await loadProjectAudioEnvelope(project.audio_clips, project.step_time_ms, frameCount)
      : emptyAudioEnvelope(frameCount);

  // Collapse every clip on the lane into one physical audio file - the
  // hardware player only understands a single linked audio track per
  // sequence - and one for each chapter. A deterministic filename means
  // re-baking overwrites rather than accumulating mixdown files.
  const wavName = (fseq: string) => `${fseq.replace(/\.fseq$/, "")}.mixdown.wav`;
  const mixdownFilename = `${project.name}.mixdown.wav`;
  let audioTrack: string | undefined;
  let chapterAudio: (string | undefined)[] = found.map(() => undefined);
  if (project.audio_clips.length > 0) {
    const [whole, ...parts] = await renderMixdown(
      project.audio_clips,
      project.step_time_ms,
      frameCount,
      [{ start: 0, end: frameCount }, ...found],
    );
    const files = [
      new File([whole], mixdownFilename, { type: "audio/wav" }),
      ...parts.map(
        (part, i) => new File([part], wavName(chapterNames[i]), { type: "audio/wav" }),
      ),
    ];
    for (const file of files) {
      const uploaded = await fileUpload({ body: { file } });
      if (uploaded.error) {
        return {
          error: `Couldn't upload the mixed-down audio: ${message(uploaded.error)}`,
          chapters: 0,
          sequences: [],
        };
      }
    }
    audioTrack = mixdownFilename;
    chapterAudio = chapterNames.map(wavName);
  } else {
    // Keep audio that was chosen on the Sequences page, but not what's left
    // over from before the project's own audio was removed
    const { data: existing } = await getSequenceMeta({ path: { filename } });
    const chosen = existing?.audio_track ?? undefined;
    if (chosen !== mixdownFilename) audioTrack = chosen;
  }

  const frameData = new Uint8Array(frameCount * channelCount);
  let offset = 0;

  let lastPause = performance.now();
  for (let frame = 0; frame < frameCount; frame++) {
    // Let the page update now and then, rather than freezing until it's done
    if (performance.now() - lastPause > 50) {
      // Fetching imported frames was the first half, if there are any
      const imported = project.layers.some((l) => l.clips.some((c) => isImported(c.effect)));
      onProgress(imported ? 0.5 + frame / frameCount / 2 : frame / frameCount);
      await new Promise((resolve) => setTimeout(resolve));
      lastPause = performance.now();
    }

    const colors = composite(project, index, scenesByName, patterns, frame, audioEnvelope);
    colors.forEach((c, i) => {
      frameData.set(colorToChannels(c, channels[i]), offset);
      offset += channels[i];
    });
  }

  const upload = async (name: string, frames: Uint8Array, audio: string | undefined) => {
    const baked = await bakeSequence({
      path: { filename: name },
      query: {
        step_time_ms: project.step_time_ms,
        layout_revision: index.layout.revision,
        audio_track: audio,
        source_project: project.name,
        project_fingerprint: fingerprint,
      },
      body: new Blob([frames as Uint8Array<ArrayBuffer>]),
    });
    return baked.error ? message(baked.error) : undefined;
  };

  const error = await upload(filename, frameData, audioTrack);
  if (error) return { error, chapters: 0, sequences: [] };
  for (const [i, chapter] of found.entries()) {
    const chapterError = await upload(
      chapterNames[i],
      chapterFrames(frameData, channelCount, chapter),
      chapterAudio[i],
    );
    if (chapterError) {
      return { error: `${chapter.name}: ${chapterError}`, chapters: 0, sequences: [filename] };
    }
  }

  // Its playlist plays the chapters, or the whole sequence if they've all gone
  const linked = await setProjectPlaylist({
    path: { name: project.name },
    body: {
      sequence: filename,
      chapters: found.map((chapter, i) => ({
        sequence: chapterNames[i],
        play_once: !chapter.repeat,
        times: chapter.times,
      })),
    },
  });
  // An older server, without playlists for projects, answers with something else
  const data = linked.data;
  if (linked.error || !Array.isArray(data?.removed)) {
    return {
      error: `Baked, but the playlist couldn't be updated: ${linked.error ? message(linked.error) : "the server doesn't know how. Is it up to date?"}`,
      chapters: found.length,
      sequences: [filename, ...chapterNames],
    };
  }
  return {
    playlist: data.playlist ?? undefined,
    chapters: found.length,
    sequences: [filename, ...chapterNames],
  };
}
