import type { AudioClip } from "#lib/sequenceProject.js";

import { decodeAudio } from "#lib/audioDecode.js";

const MIXDOWN_SAMPLE_RATE = 44100;

/**
 * Renders every audio clip on the project's lane into physical mono WAV files (silence
 * outside every clip), for baked `.fseq`s to reference - the real hardware player only
 * understands a single linked audio file per sequence (`src/player.rs`), so multi-clip
 * editing has to collapse back down to this before baking, the same way `bakeProject`
 * already renders every visual frame client-side rather than asking the backend to
 * understand effects.
 *
 * There's a file for each part, from its `start` frame up to its `end`, so each part's
 * sound lines up with a sequence made from the same frames.
 */
export async function renderMixdown(
  clips: AudioClip[],
  stepTimeMs: number,
  frameCount: number,
  parts: { start: number; end: number }[],
): Promise<Blob[]> {
  const samples = await mixAudio(clips, stepTimeMs, frameCount);
  const at = (frame: number) =>
    Math.min(samples.length, Math.round(((frame * stepTimeMs) / 1000) * MIXDOWN_SAMPLE_RATE));
  return parts.map(({ start, end }) =>
    encodeWav(samples.subarray(at(start), at(end)), MIXDOWN_SAMPLE_RATE),
  );
}

/** Every clip mixed together, as mono samples spanning the whole project */
async function mixAudio(
  clips: AudioClip[],
  stepTimeMs: number,
  frameCount: number,
): Promise<Float32Array> {
  const totalSeconds = (frameCount * stepTimeMs) / 1000;
  const offlineCtx = new OfflineAudioContext(
    1,
    Math.max(1, Math.ceil(totalSeconds * MIXDOWN_SAMPLE_RATE)),
    MIXDOWN_SAMPLE_RATE,
  );

  for (const clip of clips) {
    const { channelData, sampleRate } = await decodeAudio(clip.file);

    const buffer = offlineCtx.createBuffer(1, channelData.length, sampleRate);
    // `decodeAudio`'s Float32Array is always backed by a plain ArrayBuffer
    // (allocated via `new Float32Array(length)`), never a SharedArrayBuffer -
    // this copy just gives TS a concretely-typed one to satisfy
    // `copyToChannel`'s stricter typed-array generic.
    buffer.copyToChannel(new Float32Array(channelData), 0);

    const source = offlineCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(offlineCtx.destination);

    // AudioBufferSourceNode.start(when, offset, duration) plays just
    // [offset, offset + duration) of `buffer` starting at context time
    // `when` - exactly the clip's trim/placement, with no manual sample
    // slicing needed.
    const startTime = (clip.start_frame * stepTimeMs) / 1000;
    const duration = (clip.length_frames * stepTimeMs) / 1000;
    source.start(startTime, clip.source_offset_seconds, duration);
  }

  const rendered = await offlineCtx.startRendering();
  return rendered.getChannelData(0);
}

/** Encodes mono samples as 16-bit PCM WAV - a plain header plus raw samples, no
 * third-party encoder needed. */
export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const numChannels = 1;
  const numFrames = samples.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;

  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); // byte rate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}
