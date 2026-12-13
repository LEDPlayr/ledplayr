/**
 * Lip sync: words into mouth shapes, and shapes spread across the time they're sung.
 * See docs/internals/LipSync.md.
 */

import { newId } from "#lib/utils.js";

/** Papagayo's mouth shapes, which xLights' faces use too */
export type MouthShape = "AI" | "E" | "O" | "U" | "WQ" | "MBP" | "FV" | "L" | "etc" | "rest";

export interface Timed {
  start_frame: number;
  length_frames: number;
}
export interface ShapeSpan extends Timed {
  shape: MouthShape;
}
export interface Word extends Timed {
  text: string;
  shapes: ShapeSpan[];
}
export interface Phrase extends Timed {
  id: string;
  text: string;
  words: Word[];
}

/** The words of a song for one singer, as a lane on the timeline */
export interface LyricsTrack {
  id: string;
  name: string;
  phrases: Phrase[];
  /** Sounds-like spellings for words the dictionary doesn't know: "chilli" → "chilly" */
  spellings: Record<string, string>;
}

/** A mouth shape, and whether it's held because it has a vowel in it */
export interface HeldShape {
  shape: MouthShape;
  held: boolean;
}

/** The shapes of a word, from the dictionary: "MERRY" is MBP E etc E */
export interface Dictionary {
  get(word: string): HeldShape[] | undefined;
}

/** Each of CMUdict's 39 sounds, without stress, and the shape the mouth makes for it */
const SHAPE_OF: Record<string, MouthShape> = {
  AA: "AI",
  AE: "AI",
  AH: "AI",
  AO: "O",
  AW: "O",
  AY: "AI",
  B: "MBP",
  CH: "etc",
  D: "etc",
  DH: "etc",
  EH: "E",
  ER: "E",
  EY: "E",
  F: "FV",
  G: "etc",
  HH: "etc",
  IH: "AI",
  IY: "E",
  JH: "etc",
  K: "etc",
  L: "L",
  M: "MBP",
  N: "etc",
  NG: "etc",
  OW: "O",
  OY: "WQ",
  P: "MBP",
  R: "etc",
  S: "etc",
  SH: "etc",
  T: "etc",
  TH: "etc",
  UH: "U",
  UW: "U",
  V: "FV",
  W: "WQ",
  Y: "etc",
  Z: "etc",
  ZH: "etc",
};

/** Vowels are held while singing. Other sounds are quick. */
const VOWELS = new Set([
  "AA",
  "AE",
  "AH",
  "AO",
  "AW",
  "AY",
  "EH",
  "ER",
  "EY",
  "IH",
  "IY",
  "OW",
  "OY",
  "UH",
  "UW",
]);

/** The words of a phrase as they're shown, without the punctuation around them */
export function wordsIn(text: string): string[] {
  return text
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, "").replace(/^'+|'+$/g, ""))
    .filter((w) => w.length > 0);
}

/** How a word is looked up, in the dictionary and in a track's spellings */
export const keyOf = (word: string) => word.toLowerCase();

/** A word's shapes, and whether they're known or only guessed from its letters */
export function shapesOf(
  word: string,
  dictionary: Dictionary,
  spellings: Record<string, string> = {},
): { shapes: HeldShape[]; known: boolean } {
  const spelling = spellings[keyOf(word)];
  if (spelling !== undefined) {
    // A spelling is made of words the dictionary knows, or that are guessed
    return {
      shapes: joined(wordsIn(spelling).map((w) => lookUp(w, dictionary).shapes)),
      known: true,
    };
  }
  return lookUp(word, dictionary);
}

function lookUp(word: string, dictionary: Dictionary): { shapes: HeldShape[]; known: boolean } {
  const whole = dictionary.get(word.toUpperCase());
  if (whole) return { shapes: whole, known: true };
  // "Ho-ho" is "ho" twice
  const parts = word.split("-").filter((p) => p.length > 0);
  if (parts.length > 1) {
    const found = parts.map((p) => lookUp(p, dictionary));
    return { shapes: joined(found.map((f) => f.shapes)), known: found.every((f) => f.known) };
  }
  return { shapes: shapesFor(guessSounds(word)), known: false };
}

/** Shapes one after another, where the same shape either side of a join is one shape */
function joined(lists: HeldShape[][]): HeldShape[] {
  const shapes: HeldShape[] = [];
  for (const { shape, held } of lists.flat()) {
    const last = shapes.at(-1);
    if (last?.shape === shape) last.held ||= held;
    else shapes.push({ shape, held });
  }
  return shapes;
}

/** Letters, and pairs of letters, and the sounds they usually make */
const LETTER_SOUNDS: [string, string[]][] = [
  ["tch", ["CH"]],
  ["ch", ["CH"]],
  ["sh", ["SH"]],
  ["th", ["TH"]],
  ["ph", ["F"]],
  ["wh", ["W"]],
  ["ck", ["K"]],
  ["ng", ["NG"]],
  ["qu", ["K", "W"]],
  ["oo", ["UW"]],
  ["ee", ["IY"]],
  ["ea", ["IY"]],
  ["ie", ["IY"]],
  ["ou", ["AW"]],
  ["ow", ["OW"]],
  ["oy", ["OY"]],
  ["oi", ["OY"]],
  ["ay", ["EY"]],
  ["ai", ["EY"]],
  ["au", ["AO"]],
  ["aw", ["AO"]],
  ["a", ["AE"]],
  ["b", ["B"]],
  ["c", ["K"]],
  ["d", ["D"]],
  ["e", ["EH"]],
  ["f", ["F"]],
  ["g", ["G"]],
  ["h", ["HH"]],
  ["i", ["IH"]],
  ["j", ["JH"]],
  ["k", ["K"]],
  ["l", ["L"]],
  ["m", ["M"]],
  ["n", ["N"]],
  ["o", ["AA"]],
  ["p", ["P"]],
  ["q", ["K"]],
  ["r", ["R"]],
  ["s", ["S"]],
  ["t", ["T"]],
  ["u", ["AH"]],
  ["v", ["V"]],
  ["w", ["W"]],
  ["x", ["K", "S"]],
  ["y", ["Y"]],
  ["z", ["Z"]],
];

/** A rough guess at a word's sounds from its letters, for words the dictionary doesn't know */
export function guessSounds(word: string): string[] {
  let letters = word.toLowerCase().replace(/[^a-z]/g, "");
  // A silent e at the end, as in "cake"
  if (letters.length > 2 && letters.endsWith("e") && !/[aeiou]e$/.test(letters)) {
    letters = letters.slice(0, -1);
  }
  const sounds: string[] = [];
  for (let i = 0; i < letters.length;) {
    // A y at the end is a vowel, as in "happy"
    if (letters[i] === "y" && i === letters.length - 1 && i > 0) {
      sounds.push("IY");
      i++;
      continue;
    }
    const [spelt, said] = LETTER_SOUNDS.find(([l]) => letters.startsWith(l, i)) ?? ["", []];
    // Double letters, as in "chilli", are one sound
    if (said.length > 0 && sounds.at(-1) !== said[0]) sounds.push(...said);
    i += Math.max(1, spelt.length);
  }
  return sounds;
}

/**
 * The shapes for some sounds, in order. Neighbouring sounds with the same shape are one
 * shape, so "Christmas", K R IH S M AH S, is etc AI etc MBP AI etc. A shape with a vowel
 * in it is held.
 */
export function shapesFor(sounds: string[]): HeldShape[] {
  return joined([
    sounds.flatMap((sound) => {
      const shape = SHAPE_OF[sound] as MouthShape | undefined;
      return shape ? [{ shape, held: VOWELS.has(sound) }] : [];
    }),
  ]);
}

/** Split a span into `n` parts as evenly as whole frames allow */
export function spreadEvenly(start: number, length: number, n: number): Timed[] {
  const at = (i: number) => start + Math.round((length * i) / n);
  return Array.from({ length: n }, (_, i) => ({
    start_frame: at(i),
    length_frames: at(i + 1) - at(i),
  }));
}

/**
 * Spread a word's shapes across it: quick shapes get a frame each, and held ones share
 * what's left. A word too short for that has its shapes spread evenly, and any that get
 * no frames are left out.
 */
function spreadShapes(shapes: HeldShape[], start: number, length: number): ShapeSpan[] {
  const held = shapes.filter((s) => s.held).length;
  const quick = shapes.length - held;
  let spans: Timed[];
  if (held === 0 || length < quick + held) {
    spans = spreadEvenly(start, length, shapes.length);
  } else {
    const each = (length - quick) / held;
    let at = 0;
    spans = shapes.map((s, i) => {
      const from = Math.round(at);
      at += s.held ? each : 1;
      const to = i === shapes.length - 1 ? length : Math.round(at);
      return { start_frame: start + from, length_frames: to - from };
    });
  }
  return shapes
    .map((s, i) => ({ ...spans[i], shape: s.shape }))
    .filter((s) => s.length_frames > 0);
}

/** A word, with its shapes, sung over the given frames */
export function wordAt(
  text: string,
  span: Timed,
  dictionary: Dictionary,
  spellings: Record<string, string> = {},
): Word {
  const { shapes } = shapesOf(text, dictionary, spellings);
  return { text, ...span, shapes: spreadShapes(shapes, span.start_frame, span.length_frames) };
}

/** A phrase sung over the given frames, with its words spread evenly across it, as xLights does */
export function phraseAt(
  text: string,
  span: Timed,
  dictionary: Dictionary,
  spellings: Record<string, string> = {},
  id: string = newId(),
): Phrase {
  const words = wordsIn(text);
  const spans = spreadEvenly(span.start_frame, span.length_frames, words.length);
  return {
    id,
    text,
    ...span,
    words: words
      .map((w, i) => wordAt(w, spans[i], dictionary, spellings))
      .filter((w) => w.length_frames > 0),
  };
}

/**
 * Move the boundary between a phrase's word and the one after it, as near to `frame` as
 * leaves each at least a frame. Both words' shapes are spread again.
 */
export function moveBoundary(
  phrase: Phrase,
  index: number,
  frame: number,
  dictionary: Dictionary,
  spellings: Record<string, string> = {},
) {
  const [before, after] = [phrase.words[index], phrase.words[index + 1]];
  if (!before || !after) return;
  const end = after.start_frame + after.length_frames;
  const at = Math.max(before.start_frame + 1, Math.min(end - 1, Math.round(frame)));
  phrase.words[index] = wordAt(
    before.text,
    { start_frame: before.start_frame, length_frames: at - before.start_frame },
    dictionary,
    spellings,
  );
  phrase.words[index + 1] = wordAt(
    after.text,
    { start_frame: at, length_frames: end - at },
    dictionary,
    spellings,
  );
}

/** Move a phrase, with its words and shapes, by some frames */
export function shiftPhrase(phrase: Phrase, frames: number) {
  phrase.start_frame += frames;
  for (const word of phrase.words) {
    word.start_frame += frames;
    for (const shape of word.shapes) shape.start_frame += frames;
  }
}

/** Give a word a sounds-like spelling, or take it away, and work out its shapes again everywhere */
export function respell(
  track: LyricsTrack,
  word: string,
  spelling: string,
  dictionary: Dictionary,
) {
  const key = keyOf(word);
  if (wordsIn(spelling).length > 0) track.spellings[key] = spelling.trim();
  else delete track.spellings[key];
  for (const phrase of track.phrases) {
    phrase.words = phrase.words.map((w) =>
      keyOf(w.text) === key ? wordAt(w.text, w, dictionary, track.spellings) : w,
    );
  }
}

/** Where a track's lyrics end */
export function lyricsEnd(track: LyricsTrack): number {
  return Math.max(0, ...track.phrases.map((p) => p.start_frame + p.length_frames));
}

/**
 * A track with every frame number changed, as when the frame rate changes. Words and
 * shapes that end up with no frames are left out.
 */
export function retimeTrack(track: LyricsTrack, at: (frame: number) => number): LyricsTrack {
  const moved = <T extends Timed>(t: T): T => {
    const start = at(t.start_frame);
    return {
      ...t,
      start_frame: start,
      length_frames: at(t.start_frame + t.length_frames) - start,
    };
  };
  return {
    ...track,
    phrases: track.phrases.map(moved).map((phrase) => ({
      ...phrase,
      length_frames: Math.max(1, phrase.length_frames),
      words: phrase.words
        .map(moved)
        .filter((w) => w.length_frames > 0)
        .map((w) => ({ ...w, shapes: w.shapes.map(moved).filter((s) => s.length_frames > 0) })),
    })),
  };
}

/** The words of a phrase that the dictionary doesn't know, and have no spelling */
export function unknownWords(
  phrase: Phrase,
  dictionary: Dictionary,
  spellings: Record<string, string> = {},
): string[] {
  return phrase.words
    .map((w) => w.text)
    .filter((w) => !shapesOf(w, dictionary, spellings).known);
}

/** The letters the dictionary uses for each shape. Upper case is held. */
const LETTER_SHAPES: Record<string, MouthShape> = {
  a: "AI",
  e: "E",
  o: "O",
  u: "U",
  w: "WQ",
  m: "MBP",
  f: "FV",
  l: "L",
  t: "etc",
};

/**
 * Read the dictionary, as made by `scripts/build-cmudict.py`. Each line is a word and its
 * shapes, as "4RY tAtmEtE". The word starts with how many letters it shares with the word
 * before, so that's MERRY after MERR..., and its shapes are a letter each.
 */
export function parseDictionary(text: string): Dictionary {
  const entries = new Map<string, string>();
  let previous = "";
  for (const line of text.split("\n")) {
    const space = line.indexOf(" ");
    if (space < 1) continue;
    const word = previous.slice(0, Number(line[0])) + line.slice(1, space);
    entries.set(word, line.slice(space + 1));
    previous = word;
  }
  return {
    get: (word) => {
      const letters = entries.get(word);
      if (letters === undefined) return undefined;
      return [...letters].map((l) => ({
        shape: LETTER_SHAPES[l.toLowerCase()],
        held: l !== l.toLowerCase(),
      }));
    },
  };
}

export const DICTIONARY_URL = "/cmudict/cmudict.txt.gz";

let loading: Promise<Dictionary> | undefined;

/**
 * The pronouncing dictionary, fetched the first time it's asked for. It's only needed
 * while lyrics are edited: their shapes are saved, so baking never needs it.
 */
export function loadDictionary(): Promise<Dictionary> {
  loading ??= fetchDictionary().catch((e: unknown) => {
    loading = undefined;
    throw e;
  });
  return loading;
}

async function fetchDictionary(): Promise<Dictionary> {
  const response = await fetch(DICTIONARY_URL);
  if (!response.ok) throw new Error(`The dictionary couldn't be loaded: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  // A dev server may have unpacked it already
  const gzipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
  const text = gzipped
    ? await new Response(
        new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
      ).text()
    : new TextDecoder().decode(bytes);
  return parseDictionary(text);
}
