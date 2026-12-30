import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  findRhythm,
  hearWords,
  helpersInstalled,
  readAllin1,
  readBeats,
  readWhisper,
} from "./songHelpers.js";

let dir: string;

/** Puts programs on the PATH that do what the real ones would, as shell scripts */
async function install(programs: Record<string, string>) {
  for (const [name, script] of Object.entries(programs)) {
    await writeFile(join(dir, name), `#!/bin/sh\n${script}\n`);
    await chmod(join(dir, name), 0o755);
  }
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ledplayr-test-"));
  vi.stubEnv("PATH", `${dir}:/bin:/usr/bin`);
  vi.stubEnv("XDG_CACHE_HOME", join(dir, "cache"));
  vi.stubEnv("LEDPLAYR_WHISPER_MODEL", "");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true });
});

const WAV = new Uint8Array([1, 2, 3]);

it("reads allin1's sections, without the silence at each end", () => {
  const json = JSON.stringify({
    beats: [1, 2],
    downbeats: [1],
    segments: [
      { start: 0, end: 1, label: "start" },
      { start: 1, end: 9, label: "verse" },
      { start: 9, end: 10, label: "end" },
    ],
  });
  expect(readAllin1(json)).toEqual({
    beats: [1, 2],
    downbeats: [1],
    sections: [{ start: 1, end: 9, label: "verse" }],
  });
});

it("reads beat_this's beats, where 1 starts a bar", () => {
  expect(readBeats("0.5\t3\n1.0\t4\n1.5\t1\n2.0\t2\n")).toEqual({
    beats: [0.5, 1, 1.5, 2],
    downbeats: [1.5],
  });
});

it("reads Whisper's words, and leaves them out if any have no time", () => {
  const segment = { start: 1, end: 3, text: " Oh 7 " };
  const words = [{ word: " Oh", start: 1, end: 2 }, { word: "7" }];
  expect(readWhisper(JSON.stringify({ segments: [{ ...segment, words }] }))).toEqual([
    { text: "Oh 7", start: 1, end: 3 },
  ]);
  const timed = [words[0], { word: " 7", start: 2, end: 3 }];
  expect(readWhisper(JSON.stringify({ segments: [{ ...segment, words: timed }] }))).toEqual([
    {
      text: "Oh 7",
      start: 1,
      end: 3,
      words: [
        { text: "Oh", start: 1, end: 2 },
        { text: "7", start: 2, end: 3 },
      ],
    },
  ]);
});

it("does without helpers that aren't installed", async () => {
  expect(await findRhythm(WAV)).toEqual({ problems: [] });
  expect(await hearWords(WAV)).toEqual({ problems: [] });
  expect((await helpersInstalled()).not_installed).toHaveProperty("allin1");
});

it("goes on to the next helper if one fails, and says why", async () => {
  await install({
    allin1: "echo 'out of memory' >&2; exit 1",
    beat_this: `printf '1\\t1\\n2\\t2\\n' > "$3"`,
  });
  const { result, by, problems } = await findRhythm(WAV);
  expect(by).toBe("beat_this");
  expect(result?.beats).toEqual([1, 2]);
  expect(problems).toEqual([expect.stringContaining("out of memory")]);
});

it("works each song out once", async () => {
  const count = join(dir, "count");
  await install({ beat_this: `echo x >> ${count}; printf '1\\t1\\n2\\t2\\n' > "$3"` });
  await findRhythm(WAV);
  await install({ beat_this: "exit 1" });
  expect((await findRhythm(WAV)).by).toBe("beat_this");
  // Another song isn't mistaken for it
  expect((await findRhythm(new Uint8Array([4]))).result).toBeUndefined();
});

it("listens to just the singing if it can", async () => {
  const json = `{"segments":[{"start":0,"end":1,"text":"$(cat "$1")"}]}`.replaceAll('"', '\\"');
  await install({
    demucs: `mkdir -p "$4/htdemucs/song"; printf singing > "$4/htdemucs/song/vocals.wav"`,
    whisper: `echo "${json.replace('\\"$1\\"', "$1")}" > "$5/$(basename "$1" .wav).json"`,
  });
  const { result, by } = await hearWords(WAV);
  expect(by).toBe("whisper");
  expect(result).toEqual([{ text: "singing", start: 0, end: 1 }]);
});
