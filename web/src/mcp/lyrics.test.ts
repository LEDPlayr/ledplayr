import { afterEach, expect, it, vi } from "vitest";

import { parseDictionary } from "#lib/lipSync.js";
import { lookUpLyrics, lyricsTrack, readLrc } from "./lyrics.js";

const dictionary = parseDictionary("0BELLS mElt\n0JINGLE tAtl\n");
afterEach(() => vi.unstubAllGlobals());

it("reads LRC, where a line ends when the next starts", () => {
  const lrc = "[ar:Somebody]\n[00:01.50]Jingle bells\n[00:03.00]\n[01:02.25]All the way\n";
  expect(readLrc(lrc)).toEqual([
    { text: "Jingle bells", start: 1.5, end: 3 },
    { text: "All the way", start: 62.25, end: 66.25 },
  ]);
});

it("reads LRC lines that are sung more than once", () => {
  expect(
    readLrc("[00:10.00][00:20.00]Hey\n[00:15.00]You").map((l) => [l.text, l.start]),
  ).toEqual([
    ["Hey", 10],
    ["You", 15],
    ["Hey", 20],
  ]);
});

it("only sends the title and artist, and puts lyrics with times first", async () => {
  const song = { trackName: "Bells", artistName: "A", albumName: null, duration: 60 };
  const fetched = vi.fn((_url: URL, _init: RequestInit) =>
    Promise.resolve(
      Response.json([
        { ...song, plainLyrics: "Jingle", syncedLyrics: null },
        { ...song, plainLyrics: "Jingle", syncedLyrics: "[00:01.00]Jingle" },
      ]),
    ),
  );
  vi.stubGlobal("fetch", fetched);
  const found = await lookUpLyrics("Bells", "A & B");
  expect(String(fetched.mock.calls[0][0])).toBe(
    "https://lrclib.net/api/search?track_name=Bells&artist_name=A+%26+B",
  );
  expect(found[0].lines).toEqual([{ text: "Jingle", start: 1, end: 5 }]);
  expect(found[1].text).toBe("Jingle");
});

it("spreads words with no times evenly, and says which it doesn't know", () => {
  const { track, unknown } = lyricsTrack(
    "Singer",
    [{ text: "Jingle zorbing", start: 1, end: 3 }],
    25,
    dictionary,
  );
  expect(track.phrases[0]).toMatchObject({ start_frame: 40, length_frames: 80 });
  expect(track.phrases[0].words.map((w) => w.start_frame)).toEqual([40, 80]);
  expect(unknown).toEqual(["zorbing"]);
  const spelt = { Zorbing: "bells" };
  expect(
    lyricsTrack("S", [{ text: "zorbing", start: 0, end: 1 }], 25, dictionary, spelt).unknown,
  ).toEqual([]);
});

it("uses each word's time, keeping them in the line and apart", () => {
  const words = [
    { text: "Jingle", start: 1.1, end: 1.6 },
    { text: "bells", start: 1.5, end: 9 },
  ];
  const lines = [
    { text: "Jingle bells", start: 1, end: 2.2, words },
    { text: "Bells", start: 2, end: 3 },
  ];
  const { phrases } = lyricsTrack("Singer", lines, 25, dictionary).track;
  // Cut short by the next line
  expect(phrases[0]).toMatchObject({ start_frame: 40, length_frames: 40 });
  expect(phrases[0].words.map((w) => [w.start_frame, w.length_frames])).toEqual([
    [44, 20],
    [64, 16],
  ]);
});
