/**
 * Precomputes a per-output-frame audio envelope (band energies + a beat
 * flag) from a project's audio track, once per load - not something
 * effects compute themselves. Consumed the same way `patterns` is: a plain
 * lookup array indexed by frame, handed into `composite()`/effect
 * evaluation (see `#lib/sequenceCompositor.ts`).
 *
 * Deliberately no FFT/third-party DSP dependency: band energy is extracted
 * with a simple 2nd-order band-pass filter per band (RBJ cookbook biquad)
 * followed by an RMS over each frame's sample window - "simple bands +
 * energy flux," not a full spectral analysis. Both the filter and the
 * per-frame RMS/beat-flux logic are pure math over a `Float32Array` of
 * decoded PCM, so they're testable without a browser; only
 * `loadProjectAudioEnvelope` itself needs the Web Audio API (`decodeAudioData`),
 * which only exists in a browser.
 */

import type { AudioClip } from "#lib/sequenceProject.js";

import { decodeAudio } from "#lib/audioDecode.js";

export interface AudioEnvelope {
  frameCount: number;
  /** 0-1 normalized energy per output frame, one array per band. */
  bass: Float32Array;
  mid: Float32Array;
  treble: Float32Array;
  /** 1 where a beat/onset was detected at that frame, else 0. */
  beat: Uint8Array;
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** RBJ Audio EQ Cookbook constant-skirt-gain band-pass, centered on
 * `centerFreq` with quality factor `q` (higher `q` = narrower band). Peak
 * gain isn't 0dB-normalized - fine here since every band is independently
 * normalized to `[0,1]` afterward, only relative energy over time matters. */
function bandPassCoeffs(sampleRate: number, centerFreq: number, q: number): BiquadCoeffs {
  const w0 = (2 * Math.PI * centerFreq) / sampleRate;
  const alpha = Math.sin(w0) / (2 * q);
  const cosw0 = Math.cos(w0);
  const a0 = 1 + alpha;
  return {
    b0: alpha / a0,
    b1: 0,
    b2: -alpha / a0,
    a1: (-2 * cosw0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function applyBiquad(samples: Float32Array, c: BiquadCoeffs): Float32Array {
  const out = new Float32Array(samples.length);
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x0 = samples[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

interface Band {
  low: number;
  high: number;
}

const BASS_BAND: Band = { low: 20, high: 250 };
const MID_BAND: Band = { low: 250, high: 2000 };
const TREBLE_BAND: Band = { low: 2000, high: 8000 };

function bandFilterCoeffs(sampleRate: number, band: Band): BiquadCoeffs {
  const center = Math.sqrt(band.low * band.high);
  const q = center / (band.high - band.low);
  return bandPassCoeffs(sampleRate, center, q);
}

/** RMS of `filtered` within each of `frameCount` consecutive windows of
 * `samplesPerFrame` samples, normalized so the loudest frame is 1. Returns
 * an all-zero array (rather than dividing by zero) for a silent/empty
 * signal. */
function rmsPerFrame(
  filtered: Float32Array,
  samplesPerFrame: number,
  frameCount: number,
): Float32Array {
  const out = new Float32Array(frameCount);
  for (let frame = 0; frame < frameCount; frame++) {
    const start = Math.floor(frame * samplesPerFrame);
    const end = Math.min(filtered.length, Math.floor((frame + 1) * samplesPerFrame));
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      sumSq += filtered[i] * filtered[i];
    }
    out[frame] = end > start ? Math.sqrt(sumSq / (end - start)) : 0;
  }

  const max = Math.max(...out);
  if (max > 0) {
    for (let i = 0; i < out.length; i++) {
      out[i] /= max;
    }
  }
  return out;
}

/** Flags a frame as a beat/onset when its energy rose more sharply than the
 * surrounding (centered) window's mean rise by `thresholdFactor` standard
 * deviations, with a refractory gap afterward so one loud onset can't
 * double-fire across consecutive frames. */
function detectBeats(
  broadbandEnergy: Float32Array,
  windowFrames: number,
  refractoryFrames: number,
  thresholdFactor = 1.5,
): Uint8Array {
  const n = broadbandEnergy.length;
  const flux = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    flux[i] = Math.max(0, broadbandEnergy[i] - broadbandEnergy[i - 1]);
  }

  const beat = new Uint8Array(n);
  let refractory = 0;
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - windowFrames);
    const end = Math.min(n, i + windowFrames + 1);
    let sum = 0;
    for (let j = start; j < end; j++) sum += flux[j];
    const mean = sum / (end - start);
    let variance = 0;
    for (let j = start; j < end; j++) variance += (flux[j] - mean) ** 2;
    const std = Math.sqrt(variance / (end - start));

    if (refractory > 0) {
      refractory--;
      continue;
    }
    if (flux[i] > mean + thresholdFactor * std && flux[i] > 0) {
      beat[i] = 1;
      refractory = refractoryFrames;
    }
  }
  return beat;
}

/**
 * Core DSP, decoupled from the Web Audio API so it can be exercised with
 * synthetic PCM in a test/script environment: given a decoded mono channel
 * and its sample rate, produce one envelope value per output frame.
 */
function computeAudioEnvelope(
  channelData: Float32Array,
  sampleRate: number,
  stepTimeMs: number,
  frameCount: number,
): AudioEnvelope {
  const samplesPerFrame = (sampleRate * stepTimeMs) / 1000;

  const bass = rmsPerFrame(
    applyBiquad(channelData, bandFilterCoeffs(sampleRate, BASS_BAND)),
    samplesPerFrame,
    frameCount,
  );
  const mid = rmsPerFrame(
    applyBiquad(channelData, bandFilterCoeffs(sampleRate, MID_BAND)),
    samplesPerFrame,
    frameCount,
  );
  const treble = rmsPerFrame(
    applyBiquad(channelData, bandFilterCoeffs(sampleRate, TREBLE_BAND)),
    samplesPerFrame,
    frameCount,
  );
  const broadband = rmsPerFrame(channelData, samplesPerFrame, frameCount);

  const windowFrames = Math.max(1, Math.round(500 / stepTimeMs));
  const refractoryFrames = Math.max(1, Math.round(150 / stepTimeMs));
  const beat = detectBeats(broadband, windowFrames, refractoryFrames);

  return { frameCount, bass, mid, treble, beat };
}

/** A flat, all-zero envelope - the fallback for projects with no audio
 * clips, so audio-reactive effects can read a stable neutral value instead
 * of needing to null-check the envelope everywhere. */
export function emptyAudioEnvelope(frameCount: number): AudioEnvelope {
  return {
    frameCount,
    bass: new Float32Array(frameCount),
    mid: new Float32Array(frameCount),
    treble: new Float32Array(frameCount),
    beat: new Uint8Array(frameCount),
  };
}

/**
 * Builds one project-length envelope from every audio clip on the lane:
 * each clip's own trimmed sample window is analyzed independently (so a
 * clip's bands never bleed into a neighboring clip's content) and spliced
 * into that clip's `[start_frame, start_frame + length_frames)` slice of
 * the result; frames outside every clip (gaps) stay at the zero baseline
 * from `emptyAudioEnvelope`. Effects reading the result see one ordinary
 * frame-indexed lookup, same as the single-track case - this function is
 * the only thing that knows clips exist.
 */
export async function loadProjectAudioEnvelope(
  clips: AudioClip[],
  stepTimeMs: number,
  frameCount: number,
): Promise<AudioEnvelope> {
  const merged = emptyAudioEnvelope(frameCount);

  await Promise.all(
    clips.map(async (clip) => {
      const { channelData, sampleRate } = await decodeAudio(clip.file);

      const startSample = Math.max(0, Math.floor(clip.source_offset_seconds * sampleRate));
      const durationSeconds = (clip.length_frames * stepTimeMs) / 1000;
      const endSample = Math.min(
        channelData.length,
        Math.floor(startSample + durationSeconds * sampleRate),
      );
      const slice = channelData.subarray(startSample, endSample);

      const clipEnvelope = computeAudioEnvelope(
        slice,
        sampleRate,
        stepTimeMs,
        clip.length_frames,
      );

      for (let i = 0; i < clip.length_frames; i++) {
        const frame = clip.start_frame + i;
        if (frame < 0 || frame >= frameCount) continue;
        merged.bass[frame] = clipEnvelope.bass[i];
        merged.mid[frame] = clipEnvelope.mid[i];
        merged.treble[frame] = clipEnvelope.treble[i];
        merged.beat[frame] = clipEnvelope.beat[i];
      }
    }),
  );

  return merged;
}

/** Seconds since the most recent beat at or before `frame`, scanning back at
 * most `maxLookbackFrames` - the audio-reactive equivalent of "time since
 * the clip started" for effects like `beatStrobe` that fade over a bounded
 * window. Returns `Infinity` when no beat was found within that window, so
 * callers can treat it identically to "long enough ago that it's fully
 * faded" without a special case. */
export function secondsSinceLastBeat(
  envelope: AudioEnvelope,
  frame: number,
  stepTimeMs: number,
  maxLookbackFrames: number,
): number {
  const start = Math.max(0, frame - maxLookbackFrames);
  for (let f = Math.min(frame, envelope.frameCount - 1); f >= start; f--) {
    if (envelope.beat[f]) {
      return ((frame - f) * stepTimeMs) / 1000;
    }
  }
  return Infinity;
}
