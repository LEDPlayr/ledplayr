/**
 * Shared, filename-keyed decode cache: waveform rendering, per-clip
 * audio-reactive envelope analysis, and bake-time mixdown all need the same
 * decoded PCM for a given media file, so they share one in-flight/resolved
 * `decodeAudioData` call per file rather than each re-fetching and
 * re-decoding independently. Browser-only (Web Audio API).
 */

export interface DecodedAudio {
  channelData: Float32Array;
  sampleRate: number;
}

/** Mixes a possibly-multichannel `AudioBuffer` down to a single mono
 * `Float32Array` by averaging channels. */
function mixToMono(buffer: AudioBuffer): Float32Array {
  const { numberOfChannels, length } = buffer;
  const out = new Float32Array(length);
  for (let ch = 0; ch < numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      out[i] += data[i] / numberOfChannels;
    }
  }
  return out;
}

const cache = new Map<string, Promise<DecodedAudio>>();

async function decode(file: string): Promise<DecodedAudio> {
  const response = await fetch(`/api/media/${encodeURIComponent(file)}`);
  const arrayBuffer = await response.arrayBuffer();

  const audioCtx = new AudioContext();
  try {
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    return { channelData: mixToMono(audioBuffer), sampleRate: audioBuffer.sampleRate };
  } finally {
    await audioCtx.close();
  }
}

/**
 * Decodes `file` (a media filename, served via `/api/media/{file}`) to mono
 * PCM, memoized per filename so repeated calls (e.g. the same file backing
 * multiple clips) only decode once.
 */
export function decodeAudio(file: string): Promise<DecodedAudio> {
  let pending = cache.get(file);
  if (!pending) {
    pending = decode(file);
    cache.set(file, pending);
  }
  return pending;
}

/**
 * Decodes `file` without keeping it, for a look at a file nothing's going to play: a song
 * takes tens of megabytes decoded. Uses the cache if it's already there.
 */
export function decodeAudioOnce(file: string): Promise<DecodedAudio> {
  return cache.get(file) ?? decode(file);
}

/** Forgets a file, so it's decoded again. For when it's been replaced. */
export function forgetAudio(file: string) {
  cache.delete(file);
}
