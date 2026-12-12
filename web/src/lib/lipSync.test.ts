import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";

import {
  guessSounds,
  lyricsEnd,
  moveBoundary,
  parseDictionary,
  phraseAt,
  respell,
  retimeTrack,
  shapesFor,
  shapesOf,
  shiftPhrase,
  spreadEvenly,
  unknownWords,
  wordAt,
  wordsIn,
} from "#lib/lipSync.js";

let ids = 0;
vi.mock("#lib/utils.js", () => ({ newId: () => `id-${ids++}` }));

const dictionary = parseDictionary(
  gunzipSync(readFileSync("static/cmudict/cmudict.txt.gz")).toString("utf8"),
);

/** Santa's timing track in coloured_house, from xLights, in milliseconds */
const SANTA = {
  phrase: ["Ho, Ho, Ho, Merry Christmas Everybody", 5500, 10550],
  words: [
    ["Ho", 5500, 6350],
    ["Ho", 6350, 7200],
    ["Ho", 7200, 8000],
    ["Merry", 8000, 8850],
    ["Christmas", 8850, 9700],
    ["Everybody", 9700, 10550],
  ],
  shapes: [
    ["etc", 5500, 5550],
    ["O", 5550, 6350],
    ["etc", 6350, 6400],
    ["O", 6400, 7200],
    ["etc", 7200, 7250],
    ["O", 7250, 8000],
    ["MBP", 8000, 8050],
    ["E", 8050, 8450],
    ["etc", 8450, 8500],
    ["E", 8500, 8850],
    ["etc", 8850, 8900],
    ["AI", 8900, 9250],
    ["etc", 9250, 9300],
    ["MBP", 9300, 9350],
    ["AI", 9350, 9650],
    ["etc", 9650, 9700],
    ["E", 9700, 9850],
    ["FV", 9850, 10000],
    ["etc", 10000, 10050],
    ["E", 10050, 10150],
    ["MBP", 10150, 10200],
    ["AI", 10200, 10350],
    ["etc", 10350, 10400],
    ["E", 10400, 10550],
  ],
} as const;

const names = (shapes: { shape: string }[]) => shapes.map((s) => s.shape);

/** xLights' frames are 50 ms */
const STEP = 50;
const span = (from: number, to: number) => ({
  start_frame: from / STEP,
  length_frames: (to - from) / STEP,
});

describe("Santa in coloured_house", () => {
  const shapes = SANTA.words.flatMap(
    ([text, from, to]) => wordAt(text, span(from, to), dictionary).shapes,
  );

  it("has the same 24 shapes, in the same order, as xLights", () => {
    expect(shapes.map((s) => s.shape)).toEqual(SANTA.shapes.map(([shape]) => shape));
  });

  it("has them within two frames of xLights' timing", () => {
    shapes.forEach((s, i) => {
      const [, from, to] = SANTA.shapes[i];
      expect(
        Math.abs(s.start_frame - from / STEP),
        `${i} ${s.shape} start`,
      ).toBeLessThanOrEqual(2);
      const end = s.start_frame + s.length_frames;
      expect(Math.abs(end - to / STEP), `${i} ${s.shape} end`).toBeLessThanOrEqual(2);
    });
  });

  it("spreads the phrase's words evenly, as xLights does", () => {
    const [text, from, to] = SANTA.phrase;
    const phrase = phraseAt(text, span(from, to), dictionary);
    expect(phrase.words.map((w) => w.text)).toEqual(SANTA.words.map(([w]) => w));
    phrase.words.forEach((w, i) => {
      const [, wordFrom] = SANTA.words[i];
      expect(Math.abs(w.start_frame - wordFrom / STEP)).toBeLessThanOrEqual(1);
    });
  });

  it("fills each word with its shapes, without gaps", () => {
    const [text, from, to] = SANTA.phrase;
    for (const word of phraseAt(text, span(from, to), dictionary).words) {
      let at = word.start_frame;
      for (const s of word.shapes) {
        expect(s.start_frame).toBe(at);
        at += s.length_frames;
      }
      expect(at).toBe(word.start_frame + word.length_frames);
    }
  });
});

describe("the dictionary", () => {
  it("has every word in CMUdict", () => {
    for (const word of [
      "A",
      "AARDVARK",
      "DON'T",
      "ZYWICKI",
      "MERRY",
      "MERRY-GO-ROUND",
      "MERRYFIELD",
      "MERRYMAN",
    ]) {
      expect(dictionary.get(word), word).toBeDefined();
    }
    expect(dictionary.get("CHILLI")).toBeUndefined();
  });

  it("knows which shapes are held", () => {
    expect(dictionary.get("CHRISTMAS")).toEqual([
      { shape: "etc", held: false },
      { shape: "AI", held: true },
      { shape: "etc", held: false },
      { shape: "MBP", held: false },
      { shape: "AI", held: true },
      { shape: "etc", held: false },
    ]);
  });
});

describe("words", () => {
  it("are split from a phrase without their punctuation", () => {
    expect(wordsIn(`"Ho, ho!" Don't  stop -- rock'n'roll...`)).toEqual([
      "Ho",
      "ho",
      "Don't",
      "stop",
      "rock'n'roll",
    ]);
  });

  it("merge neighbouring sounds with the same shape", () => {
    expect(shapesFor(["K", "R", "IH", "S", "M", "AH", "S"]).map((s) => s.shape)).toEqual([
      "etc",
      "AI",
      "etc",
      "MBP",
      "AI",
      "etc",
    ]);
  });

  it("are looked up in parts when hyphenated", () => {
    const { shapes, known } = shapesOf("ho-ho", dictionary);
    expect(known).toBe(true);
    expect(shapes).toEqual([
      { shape: "etc", held: false },
      { shape: "O", held: true },
      { shape: "etc", held: false },
      { shape: "O", held: true },
    ]);
  });

  it("that are unknown are reported, until they're given a spelling", () => {
    const phrase = phraseAt(
      "Chilli Heeler sings",
      { start_frame: 0, length_frames: 60 },
      dictionary,
    );
    expect(unknownWords(phrase, dictionary)).toEqual(["Chilli", "Heeler"]);
    const spellings = { chilli: "chilly", heeler: "heal er" };
    expect(unknownWords(phrase, dictionary, spellings)).toEqual([]);
    expect(names(shapesOf("Chilli", dictionary, spellings).shapes)).toEqual([
      "etc",
      "AI",
      "L",
      "E",
    ]);
  });

  it("that are unknown are guessed from their letters", () => {
    expect(guessSounds("Chilli")).toEqual(["CH", "IH", "L", "IH"]);
    expect(guessSounds("cake")).toEqual(["K", "AE", "K"]);
    expect(guessSounds("happy")).toEqual(["HH", "AE", "P", "IY"]);
    const word = wordAt("Heeler", { start_frame: 10, length_frames: 8 }, dictionary);
    expect(word.shapes.map((s) => s.shape)).toEqual(["etc", "E", "L", "E", "etc"]);
  });
});

describe("timing", () => {
  it("spreads evenly in whole frames", () => {
    expect(spreadEvenly(10, 10, 3)).toEqual([
      { start_frame: 10, length_frames: 3 },
      { start_frame: 13, length_frames: 4 },
      { start_frame: 17, length_frames: 3 },
    ]);
  });

  it("leaves out shapes a short word has no room for", () => {
    const word = wordAt("Christmas", { start_frame: 0, length_frames: 4 }, dictionary);
    expect(word.shapes.reduce((n, s) => n + s.length_frames, 0)).toBe(4);
    expect(word.shapes.every((s) => s.length_frames > 0)).toBe(true);
  });

  it("gives a word with no sounds no shapes", () => {
    expect(wordAt("123", { start_frame: 0, length_frames: 4 }, dictionary).shapes).toEqual([]);
  });
});

describe("loading the dictionary", () => {
  const gzipped = readFileSync("static/cmudict/cmudict.txt.gz");

  it("fetches it once, however often it's asked for, and unpacks it", async () => {
    vi.resetModules();
    const { loadDictionary, DICTIONARY_URL } = await import("#lib/lipSync.js");
    const fetched: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      fetched.push(url);
      return Promise.resolve(new Response(gzipped));
    });
    try {
      const [a, b] = await Promise.all([loadDictionary(), loadDictionary()]);
      expect(a).toBe(b);
      expect(fetched).toEqual([DICTIONARY_URL]);
      expect(names(a.get("MERRY") ?? [])).toEqual(["MBP", "E", "etc", "E"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reads it when a dev server has already unpacked it", async () => {
    vi.resetModules();
    const { loadDictionary } = await import("#lib/lipSync.js");
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(gunzipSync(gzipped))));
    try {
      expect(names((await loadDictionary()).get("HO") ?? [])).toEqual(["etc", "O"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("editing lyrics", () => {
  const santa = () =>
    phraseAt(
      "Ho, Ho, Ho, Merry Christmas Everybody",
      { start_frame: 110, length_frames: 101 },
      dictionary,
    );

  it("drags the words to Santa's timings, giving the same shapes as fitting them directly", () => {
    const phrase = santa();
    // xLights' word starts, in 50 ms frames
    [127, 144, 160, 177, 194].forEach((frame, i) => moveBoundary(phrase, i, frame, dictionary));
    const direct = SANTA.words.flatMap(
      ([text, from, to]) => wordAt(text, span(from, to), dictionary).shapes,
    );
    expect(phrase.words.flatMap((w) => w.shapes)).toEqual(direct);
    expect(names(phrase.words.flatMap((w) => w.shapes))).toEqual(
      SANTA.shapes.map(([shape]) => shape),
    );
  });

  it("keeps each word at least a frame long", () => {
    const phrase = santa();
    moveBoundary(phrase, 0, 0, dictionary);
    expect(phrase.words[0]).toMatchObject({ start_frame: 110, length_frames: 1 });
    moveBoundary(phrase, 0, 1000, dictionary);
    expect(phrase.words[1].length_frames).toBe(1);
  });

  it("moves a phrase with its words and shapes", () => {
    const phrase = santa();
    shiftPhrase(phrase, -10);
    expect(phrase.start_frame).toBe(100);
    expect(phrase.words[0].start_frame).toBe(100);
    expect(phrase.words[0].shapes[0].start_frame).toBe(100);
  });

  it("works out a word's shapes again everywhere when it's respelled", () => {
    const track = {
      id: "t",
      name: "Chilli",
      spellings: {},
      phrases: [
        phraseAt("Chilli chilli", { start_frame: 0, length_frames: 20 }, dictionary),
        phraseAt("Hot chilli", { start_frame: 30, length_frames: 20 }, dictionary),
      ],
    };
    respell(track, "CHILLI", "chilly", dictionary);
    expect(track.spellings).toEqual({ chilli: "chilly" });
    const chillis = track.phrases.flatMap((p) => p.words).filter((w) => w.text !== "Hot");
    for (const w of chillis) expect(names(w.shapes)).toEqual(["etc", "AI", "L", "E"]);
    respell(track, "chilli", " ", dictionary);
    expect(track.spellings).toEqual({});
    expect(lyricsEnd(track)).toBe(50);
  });

  it("keeps the times when the frame rate changes", () => {
    const track = { id: "t", name: "Santa", spellings: {}, phrases: [santa()] };
    const doubled = retimeTrack(track, (f) => f * 2);
    expect(doubled.phrases[0]).toMatchObject({ start_frame: 220, length_frames: 202 });
    const halved = retimeTrack(track, (f) => Math.round(f / 4));
    for (const w of halved.phrases[0].words) {
      expect(w.length_frames).toBeGreaterThan(0);
      expect(w.shapes.every((s) => s.length_frames > 0)).toBe(true);
    }
  });
});
