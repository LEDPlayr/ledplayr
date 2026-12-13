import type { AudioClip } from "#lib/sequenceProject.js";

import { decodeAudio } from "#lib/audioDecode.js";

const MIXDOWN_SAMPLE_RATE = 44100;

/**
 * Renders every audio clip on the project's lane into one physical
 * mono WAV file spanning the whole project (silence outside every clip),
 * for the baked `.fseq` to reference - the real hardware player only
 * understands a single linked audio file per sequence
 * (`src/player.rs:245`), so multi-clip editing has to collapse back down
 * to this before baking, the same way `bakeProject` already renders every
 * visual frame client-side rather than asking the backend to understand
 * effects.
 */
export async function renderMixdown(
  clips: AudioClip[],
  stepTimeMs: number,
  frameCount: number,
): Promise<Blob> {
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
  return encodeWav(rendered);
}

/** Encodes a (mono or multi-channel, interleaved) `AudioBuffer` as 16-bit
 * PCM WAV - a plain header plus raw samples, no third-party encoder
 * needed. */
function encodeWav(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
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

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) channels.push(buffer.getChannelData(ch));

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const clamped = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}
