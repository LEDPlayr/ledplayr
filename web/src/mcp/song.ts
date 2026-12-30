/**
 * Works out a song's tempo, beats, bars and sections from how loud its bass, middle and
 * treble are. It's a guess from the sound alone: programs made for it do better, and are
 * used instead when they're installed. See `songHelpers.ts`.
 */
import type { AudioEnvelope } from "#lib/audioEnvelope.js";

export interface Section {
  start: number;
  end: number;
  /** Such as "chorus", or a letter, the same for sections that sound alike */
  label: string;
  /** How loud it is, from 0 to 1, compared with the loudest */
  energy: number;
}

export interface Song {
  /** In seconds, as are all times */
  duration: number;
  bpm: number;
  beats: number[];
  /** The first beat of each bar */
  downbeats: number[];
  sections: Section[];
}

/** The envelope's frames, for working out beats: fine enough to place one to 10 ms */
export const SONG_STEP_MS = 10;
const PER_SECOND = 1000 / SONG_STEP_MS;

const mean = (values: ArrayLike<number>) => {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return values.length ? sum / values.length : 0;
};
const deviation = (values: ArrayLike<number>) => {
  const m = mean(values);
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += (values[i] - m) ** 2;
  return values.length ? Math.sqrt(sum / values.length) : 0;
};

/** How much louder each frame is than the one before, on a scale nearer to hearing */
function rises(band: Float32Array): Float32Array {
  const out = new Float32Array(band.length);
  const loud = (v: number) => Math.log1p(100 * v);
  for (let i = 1; i < band.length; i++) {
    out[i] = Math.max(0, loud(band[i]) - loud(band[i - 1]));
  }
  return out;
}

function onsets({ bass, mid, treble }: AudioEnvelope): Float32Array {
  const bands = [bass, mid, treble].map(rises);
  const sum = bands[0].map((v, i) => v + bands[1][i] + bands[2][i]);
  const smooth = sum.map((v, i) => (sum[i - 1] ?? 0) / 4 + v / 2 + (sum[i + 1] ?? 0) / 4);
  const scale = deviation(smooth) || 1;
  return smooth.map((v) => v / scale);
}

/** Frames from one beat to the next, or 0 if there's no beat */
function beatPeriod(onset: Float32Array): number {
  const middle = mean(onset);
  const longest = Math.round((60 / 50) * PER_SECOND);
  const shortest = Math.round((60 / 200) * PER_SECOND);
  const similarity = new Float32Array(2 * longest + 2);
  for (let lag = shortest - 1; lag < similarity.length; lag++) {
    let sum = 0;
    for (let i = lag; i < onset.length; i++)
      sum += (onset[i] - middle) * (onset[i - lag] - middle);
    similarity[lag] = sum / onset.length;
  }
  let best = 0;
  let period = 0;
  for (let lag = shortest; lag <= longest; lag++) {
    // People hear a beat nearest 120 a minute, when twice or half as fast would fit too
    const octaves = Math.log2((60 * PER_SECOND) / lag / 120);
    const score = (similarity[lag] + similarity[2 * lag] / 2) * Math.exp(-0.5 * octaves ** 2);
    if (score > best) [best, period] = [score, lag];
  }
  return period;
}

/**
 * The beats that best fit both where sounds start and a steady tempo, by dynamic
 * programming, as in Ellis, "Beat Tracking by Dynamic Programming" (2007).
 */
function trackBeats(onset: Float32Array, period: number): number[] {
  const TIGHTNESS = 100;
  const score = new Float32Array(onset.length);
  const before = new Int32Array(onset.length).fill(-1);
  for (let i = 0; i < onset.length; i++) {
    let best = 0;
    const first = Math.max(0, i - 2 * period);
    for (let j = first; j <= i - Math.ceil(period / 2); j++) {
      const s = score[j] - TIGHTNESS * Math.log((i - j) / period) ** 2;
      if (s > best) {
        best = s;
        before[i] = j;
      }
    }
    score[i] = onset[i] + best;
  }
  let at = Math.max(0, onset.length - period);
  for (let i = at; i < onset.length; i++) if (score[i] > score[at]) at = i;
  const beats: number[] = [];
  for (; at >= 0; at = before[at]) beats.push(at);
  return beats.reverse();
}

const loudness = ({ bass, mid, treble }: AudioEnvelope, from: number, to: number) => {
  const part = (band: Float32Array) => mean(band.subarray(from, to));
  return [part(bass), part(mid), part(treble)];
};

const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));
const average = (rows: number[][]) => rows[0].map((_, i) => mean(rows.map((r) => r[i])));

/** Parts of the song that sound different from those either side, from whole bars */
function findSections(envelope: AudioEnvelope, bars: number[], duration: number): Section[] {
  const frames = envelope.frameCount;
  const edges = [0, ...bars.filter((b) => b > 0 && b < frames), frames];
  const raw = edges.slice(0, -1).map((from, i) => loudness(envelope, from, edges[i + 1]));
  const heard = raw.map((r) => r.map((v) => Math.log(v + 0.01)));
  const spread = heard[0].map((_, i) => deviation(heard.map((r) => r[i])) || 1);
  const rows = heard.map((r) => r.map((v, i) => v / spread[i]));

  // How different the four bars before each are from the four after
  const REACH = 4;
  const change = rows.map((_, i) =>
    i < 2 || i > rows.length - 2
      ? 0
      : distance(
          average(rows.slice(Math.max(0, i - REACH), i)),
          average(rows.slice(i, i + REACH)),
        ),
  );
  const enough = Math.max(0.5, mean(change) + deviation(change) / 2);
  const starts = [0];
  change
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c >= enough)
    .sort((a, b) => b.c - a.c)
    .forEach(({ i }) => {
      if (starts.every((s) => Math.abs(s - i) >= (s === 0 ? 2 : REACH))) starts.push(i);
    });
  starts.sort((a, b) => a - b);

  const kinds: number[][] = [];
  const found = starts.map((start, n) => {
    const end = starts[n + 1] ?? rows.length;
    const sound = average(rows.slice(start, end));
    let kind = kinds.findIndex((k) => distance(k, sound) < 0.8);
    if (kind < 0) kind = kinds.push(sound) - 1;
    return {
      start: edges[start] / PER_SECOND,
      end: end === rows.length ? duration : edges[end] / PER_SECOND,
      label: String.fromCharCode(65 + (kind % 26)),
      energy: mean(average(raw.slice(start, end))),
    };
  });
  const loudest = Math.max(...found.map((s) => s.energy)) || 1;
  return found.map((s) => ({ ...s, energy: s.energy / loudest }));
}

/** Sections found by something else, with how loud each is */
export function withEnergy(
  envelope: AudioEnvelope,
  sections: Omit<Section, "energy">[],
): Section[] {
  const energies = sections.map(({ start, end }) =>
    mean(loudness(envelope, Math.round(start * PER_SECOND), Math.round(end * PER_SECOND))),
  );
  const loudest = Math.max(...energies) || 1;
  return sections.map((s, i) => ({ ...s, energy: energies[i] / loudest }));
}

/** Beats a minute, from how far apart most beats are */
export function tempoOf(beats: number[]): number {
  if (beats.length < 2) return 0;
  const gaps = beats.slice(1).map((b, i) => b - beats[i]);
  const middle = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
  const steady = gaps.filter((g) => Math.abs(g - middle) < middle / 5);
  return 60 / mean(steady);
}

/** Bars of four beats, starting on the beat of the four with the most bass coming in */
function guessDownbeats(envelope: AudioEnvelope, beats: number[]): number[] {
  const bass = rises(envelope.bass);
  const strength = [0, 1, 2, 3].map((phase) =>
    mean(
      beats
        .filter((_, i) => i % 4 === phase)
        .map((b) => Math.max(...bass.subarray(Math.max(0, b - 3), b + 4))),
    ),
  );
  const first = strength.indexOf(Math.max(...strength));
  return beats.filter((_, i) => i % 4 === first);
}

/**
 * A song, from an envelope with a frame every `SONG_STEP_MS`. `known` is beats worked out
 * by something better, in seconds.
 */
export function analyseSong(
  envelope: AudioEnvelope,
  duration: number,
  known: { beats?: number[]; downbeats?: number[] } = {},
): Song {
  let beats = known.beats?.map((b) => Math.round(b * PER_SECOND));
  if (!beats) {
    const onset = onsets(envelope);
    const period = beatPeriod(onset);
    // Not before the music starts or after it ends
    const heard = (i: number) => mean(loudness(envelope, i, i + PER_SECOND)) > 0.01;
    beats = period ? trackBeats(onset, period).filter(heard) : [];
  }
  const downbeats =
    known.downbeats?.map((b) => Math.round(b * PER_SECOND)) ?? guessDownbeats(envelope, beats);
  // With no beat to go by, two seconds is about a bar
  const bars =
    downbeats.length > 1
      ? downbeats
      : Array.from({ length: Math.floor(duration / 2) }, (_, i) => i * 2 * PER_SECOND);
  const seconds = beats.map((b) => b / PER_SECOND);
  return {
    duration,
    bpm: tempoOf(known.beats ?? seconds),
    beats: known.beats ?? seconds,
    downbeats: known.downbeats ?? downbeats.map((b) => b / PER_SECOND),
    sections: findSections(envelope, bars, duration),
  };
}
