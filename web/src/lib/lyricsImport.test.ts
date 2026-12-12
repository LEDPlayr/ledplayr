import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";

import { parseDictionary } from "#lib/lipSync.js";
import { importLyrics } from "#lib/lyricsImport.js";

let ids = 0;
vi.mock("#lib/utils.js", () => ({ newId: () => `id-${ids++}` }));

const dictionary = parseDictionary(
  gunzipSync(readFileSync("static/cmudict/cmudict.txt.gz")).toString("utf8"),
);
/** A sequence as xLights writes one, with a lyrics track, a beats track and a model */
const xsq = `<?xml version="1.0" encoding="UTF-8"?>
<xsequence>
  <DisplayElements>
    <Element collapsed="0" type="timing" name="Singer" visible="1" active="0"/>
    <Element collapsed="0" type="timing" name="Beats" visible="1"/>
  </DisplayElements>
  <ElementEffects>
    <Element type="timing" name="Singer">
      <EffectLayer>
        <Effect label="Hello, Merry Christmas" startTime="1000" endTime="2550"></Effect>
      </EffectLayer>
      <EffectLayer>
        <Effect label="Hello" startTime="1000" endTime="1600"></Effect>
        <Effect label="Merry" startTime="1600" endTime="2000"></Effect>
        <Effect label="Christmas" startTime="2000" endTime="2550"></Effect>
      </EffectLayer>
      <EffectLayer>
        <Effect label="etc" startTime="1000" endTime="1050"></Effect>
        <Effect label="E" startTime="1050" endTime="1300"></Effect>
        <Effect label="L" startTime="1300" endTime="1350"></Effect>
        <Effect label="O" startTime="1350" endTime="1600"></Effect>
        <Effect label="MBP" startTime="1600" endTime="1650"></Effect>
        <Effect label="E" startTime="1650" endTime="1800"></Effect>
        <Effect label="etc" startTime="1800" endTime="1850"></Effect>
        <Effect label="E" startTime="1850" endTime="2000"></Effect>
        <Effect label="etc" startTime="2000" endTime="2050"></Effect>
        <Effect label="AI" startTime="2050" endTime="2250"></Effect>
        <Effect label="etc" startTime="2250" endTime="2300"></Effect>
        <Effect label="MBP" startTime="2300" endTime="2350"></Effect>
        <Effect label="AI" startTime="2350" endTime="2500"></Effect>
        <Effect label="etc" startTime="2500" endTime="2550"></Effect>
      </EffectLayer>
    </Element>
    <Element type="timing" name="Beats">
      <EffectLayer>
        <Effect label="1" startTime="0" endTime="500"/>
        <Effect label="2" startTime="500" endTime="1000"/>
      </EffectLayer>
    </Element>
    <Element type="model" name="Matrix">
      <EffectLayer>
        <Effect ref="0" name="Faces" startTime="1000" endTime="2550" palette="0"/>
      </EffectLayer>
    </Element>
  </ElementEffects>
</xsequence>`;

describe("importing a sequence", () => {
  const tracks = importLyrics(xsq, 50, dictionary);

  it("finds the lyrics track, and leaves out the beats", () => {
    expect(tracks.map((t) => t.name)).toEqual(["Singer"]);
  });

  it("keeps its phrase, words and shapes, at the same times", () => {
    const [phrase] = tracks[0].phrases;
    expect(phrase).toMatchObject({
      text: "Hello, Merry Christmas",
      start_frame: 20,
      length_frames: 31,
    });
    expect(phrase.words.map((w) => [w.text, w.start_frame, w.length_frames])).toEqual([
      ["Hello", 20, 12],
      ["Merry", 32, 8],
      ["Christmas", 40, 11],
    ]);
    const shapes = phrase.words.flatMap((w) => w.shapes);
    expect(shapes).toHaveLength(14);
    expect(shapes.slice(0, 2)).toEqual([
      { shape: "etc", start_frame: 20, length_frames: 1 },
      { shape: "E", start_frame: 21, length_frames: 5 },
    ]);
    expect(shapes.at(-1)).toEqual({ shape: "etc", start_frame: 50, length_frames: 1 });
  });

  it("uses frames of the project's frame rate", () => {
    const [phrase] = importLyrics(xsq, 25, dictionary)[0].phrases;
    expect([phrase.start_frame, phrase.length_frames]).toEqual([40, 62]);
  });
});

describe("importing a timing file", () => {
  const xtiming = `<?xml version="1.0" encoding="UTF-8"?>
<timings>
  <timing name="Chorus &amp; verse" SourceVersion="2024.01">
    <EffectLayer>
      <Effect label="Merry Christmas" starttime="0" endtime="1000" />
    </EffectLayer>
    <EffectLayer>
      <Effect label="Merry" starttime="0" endtime="400" />
      <Effect label="Christmas" starttime="400" endtime="1000" />
    </EffectLayer>
  </timing>
</timings>`;

  it("works out the shapes when it only has phrases and words", () => {
    const [track] = importLyrics(xtiming, 50, dictionary);
    expect(track.name).toBe("Chorus & verse");
    const [merry, christmas] = track.phrases[0].words;
    expect(merry.shapes.map((s) => s.shape)).toEqual(["MBP", "E", "etc", "E"]);
    expect(christmas.start_frame).toBe(8);
    expect(christmas.shapes.map((s) => s.shape)).toEqual([
      "etc",
      "AI",
      "etc",
      "MBP",
      "AI",
      "etc",
    ]);
  });

  it("finds nothing in a file without lyrics", () => {
    expect(importLyrics("<timings></timings>", 50, dictionary)).toEqual([]);
  });
});
