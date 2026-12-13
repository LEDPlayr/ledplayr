import type { Color, Scene } from "#lib/client/index.js";
import type { LayoutIndex } from "#lib/layout.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { get } from "svelte/store";

import { emptyAudioEnvelope, loadProjectAudioEnvelope } from "#lib/audioEnvelope.js";
import { renderMixdown } from "#lib/audioMixdown.js";
import { bakeSequence, fileUpload, getSequenceMeta } from "#lib/client/index.js";
import { loadImportedFrames } from "#lib/importedFrames.js";
import { loadProjectPatterns } from "#lib/patterns.js";
import { loadProjectPictures } from "#lib/pictureEffect.js";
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

/**
 * Render every frame of `project` client-side (the same `composite()` the
 * live preview uses) into a raw channel byte buffer, then upload it to the
 * bake endpoint to be packaged into a playable `.fseq`. This is a headless,
 * as-fast-as-possible loop, not real-time - it can take a few seconds for a
 * long sequence.
 */
export async function bakeProject(
  project: SequenceProject,
  index: LayoutIndex,
  scenesByName: Record<string, Scene>,
  filename: string,
  onProgress: (fraction: number) => void = () => {},
): Promise<{ error?: string }> {
  await loadProjectPatterns(project, index);
  await loadImportedFrames(project, index, (done) => onProgress(done / 2));
  await loadProjectPictures(project);
  const patterns = get(patternStore);

  const frameCount = totalFrames(project);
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
  // sequence. A deterministic filename means re-baking overwrites rather
  // than accumulating mixdown files.
  const mixdownFilename = `${project.name}.mixdown.wav`;
  let audioTrack: string | undefined;
  if (project.audio_clips.length > 0) {
    const mixdownBlob = await renderMixdown(
      project.audio_clips,
      project.step_time_ms,
      frameCount,
    );
    const { error: uploadError } = await fileUpload({
      body: { file: new File([mixdownBlob], mixdownFilename, { type: "audio/wav" }) },
    });
    if (uploadError) {
      return { error: uploadError.error ?? "Failed to upload audio mixdown" };
    }
    audioTrack = mixdownFilename;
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

  const { error } = await bakeSequence({
    path: { filename },
    query: {
      step_time_ms: project.step_time_ms,
      layout_revision: index.layout.revision,
      audio_track: audioTrack,
      source_project: project.name,
    },
    body: new Blob([frameData]),
  });

  return { error: error?.error ?? undefined };
}
