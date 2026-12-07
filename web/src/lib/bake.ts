import type { Color, Model, ModelGroup, Scene, Submodel } from "#lib/client/index.js";
import type { DisplayNode } from "#lib/displayMap.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { emptyAudioEnvelope, loadProjectAudioEnvelope } from "#lib/audioEnvelope.js";
import { renderMixdown } from "#lib/audioMixdown.js";
import { bakeSequence, fileUpload } from "#lib/client/index.js";
import { composite } from "#lib/sequenceCompositor.js";
import { totalFrames } from "#lib/sequenceProject.js";

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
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
  models: Model[],
  displayNodes: DisplayNode[],
  scenesByName: Record<string, Scene>,
  patterns: Record<string, Color[]>,
  groups: ModelGroup[],
  submodels: Submodel[],
  filename: string,
): Promise<{ error?: string }> {
  const frameCount = totalFrames(project);
  const channelCount = models.reduce((sum, m) => sum + m.ChannelCount, 0);

  const audioEnvelope =
    project.audio_clips.length > 0
      ? await loadProjectAudioEnvelope(project.audio_clips, project.step_time_ms, frameCount)
      : emptyAudioEnvelope(frameCount);

  // Collapse every clip on the lane into one physical audio file - the
  // hardware player only understands a single linked audio track per
  // sequence. A deterministic filename means re-baking overwrites rather
  // than accumulating mixdown files.
  let audioTrack: string | null = null;
  if (project.audio_clips.length > 0) {
    const mixdownBlob = await renderMixdown(
      project.audio_clips,
      project.step_time_ms,
      frameCount,
    );
    const mixdownFilename = `${project.name}.mixdown.wav`;
    const { error: uploadError } = await fileUpload({
      body: { myfile: new File([mixdownBlob], mixdownFilename, { type: "audio/wav" }) },
    });
    if (uploadError) {
      return { error: uploadError.error ?? "Failed to upload audio mixdown" };
    }
    audioTrack = mixdownFilename;
  }

  const frameData = new Uint8Array(frameCount * channelCount);
  let offset = 0;

  for (let frame = 0; frame < frameCount; frame++) {
    const colors = composite(
      project,
      models,
      displayNodes,
      scenesByName,
      patterns,
      groups,
      submodels,
      frame,
      audioEnvelope,
    );
    for (const c of colors) {
      frameData[offset++] = clampByte(c.r);
      frameData[offset++] = clampByte(c.g);
      frameData[offset++] = clampByte(c.b);
    }
  }

  const { error } = await bakeSequence({
    path: { filename },
    body: {
      step_time_ms: project.step_time_ms,
      frame_count: frameCount,
      channel_count: channelCount,
      variables: {},
      audio_track: audioTrack,
      source_project: project.name,
      frame_data: Array.from(frameData),
    },
  });

  return { error: error?.error ?? undefined };
}
