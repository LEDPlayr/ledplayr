/**
 * A whole audio file's waveform, small enough to keep for every file on the Audio page:
 * the quietest and loudest sample in each of a few hundred slices of it.
 */
import { decodeAudioOnce } from "#lib/audioDecode.js";

export interface Peaks {
  /** The lowest then the highest sample of each slice, from -1 to 1 */
  peaks: Float32Array;
  seconds: number;
}

/** The lowest and highest of `samples` in each of `slices` equal parts */
export function peaksOf(samples: Float32Array, slices: number): Float32Array {
  const peaks = new Float32Array(slices * 2);
  const per = samples.length / slices;
  for (let s = 0; s < slices; s++) {
    let min = 0;
    let max = 0;
    const end = Math.min(samples.length, Math.ceil((s + 1) * per));
    for (let i = Math.floor(s * per); i < end; i++) {
      if (samples[i] < min) min = samples[i];
      if (samples[i] > max) max = samples[i];
    }
    peaks[s * 2] = min;
    peaks[s * 2 + 1] = max;
  }
  return peaks;
}

export const SLICES = 400;

const found = new Map<string, Promise<Peaks>>();
/** Files are decoded one at a time, so a page of them doesn't decode them all at once */
let queue: Promise<unknown> = Promise.resolve();

export function audioPeaks(file: string): Promise<Peaks> {
  let pending = found.get(file);
  if (!pending) {
    pending = queue.then(async () => {
      const { channelData, sampleRate } = await decodeAudioOnce(file);
      return { peaks: peaksOf(channelData, SLICES), seconds: channelData.length / sampleRate };
    });
    queue = pending.catch(() => {});
    found.set(file, pending);
    // Not kept if it failed, so it's tried again next time
    pending.catch(() => found.delete(file));
  }
  return pending;
}

/** Forgets a file's waveform, as it's been replaced, renamed or deleted */
export const forgetPeaks = (file: string) => found.delete(file);
