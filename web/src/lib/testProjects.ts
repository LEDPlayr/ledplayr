/** Projects for tests, made of clips, audio and layers */
import type { AudioClip, Clip, ClipEffect, SequenceProject } from "#lib/sequenceProject.js";

const RED: ClipEffect = {
  kind: "effect",
  effect: "solid",
  dimension: "any",
  params: { color: { r: 255, g: 0, b: 0 } },
  projection_scene: null,
};

export const clip = (
  id: string,
  start_frame: number,
  length_frames: number,
  effect: ClipEffect = RED,
): Clip => ({ id, start_frame, length_frames, speed: 1, effect });

export const audio = (id: string, start_frame: number, length_frames: number): AudioClip => ({
  id,
  file: `${id}.mp3`,
  start_frame,
  length_frames,
  source_offset_seconds: 0,
});

/** A project of 25ms frames, with a layer of each list of clips, targeting everything */
export function project(...layers: Clip[][]): SequenceProject {
  return {
    version: 3,
    name: "Test",
    step_time_ms: 25,
    duration_frames: 0,
    audio_clips: [],
    lyrics: [],
    layers: layers.map((clips, i) => ({
      id: `L${i}`,
      target: { type: "all" },
      blend_mode: "normal",
      opacity: 100,
      clips,
    })),
  };
}
