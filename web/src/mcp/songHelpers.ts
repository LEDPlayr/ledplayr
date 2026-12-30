/**
 * Programs that work out more about a song than `song.ts` can. None are needed: whichever
 * are on the `PATH` are used, the best first. See docs/guide/MCP.md.
 */
import type { SungLine } from "./lyrics.js";

import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { findProgram, inTempDir, run } from "./programs.js";

export interface Rhythm {
  beats: number[];
  downbeats?: number[];
  sections?: { start: number; end: number; label: string }[];
}

interface Helper<T> {
  program: string;
  /** Works on a WAV, with a folder to itself */
  use: (file: string, wav: string, dir: string, language?: string) => Promise<T>;
}

/** `allin1`'s JSON: https://github.com/mir-aidj/all-in-one */
export function readAllin1(json: string): Rhythm {
  const { beats, downbeats, segments } = JSON.parse(json) as {
    beats: number[];
    downbeats: number[];
    segments: { start: number; end: number; label: string }[];
  };
  // It marks the silence at each end as sections of their own
  const sections = segments.filter((s) => s.label !== "start" && s.label !== "end");
  return { beats, downbeats, sections: sections.length ? sections : undefined };
}

/** `beat_this`'s lines of a time, a tab, and which beat of the bar it is */
export function readBeats(text: string): Rhythm {
  const rows = text
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number))
    .filter(([time, beat]) => Number.isFinite(time) && Number.isFinite(beat));
  return {
    beats: rows.map(([time]) => time),
    downbeats: rows.filter(([, beat]) => beat === 1).map(([time]) => time),
  };
}

/** The JSON that Whisper, and the programs that work like it, write */
export function readWhisper(json: string): SungLine[] {
  const { segments } = JSON.parse(json) as {
    segments: {
      start: number;
      end: number;
      text: string;
      words?: { word: string; start?: number; end?: number }[] | null;
    }[];
  };
  return segments
    .filter((s) => s.text.trim() && s.end > s.start)
    .map(({ start, end, text, words }) => {
      // WhisperX leaves times out for words it couldn't place, such as numbers
      const timed = (words ?? []).flatMap((w) =>
        w.start !== undefined && w.end !== undefined
          ? [{ text: w.word.trim(), start: w.start, end: w.end }]
          : [],
      );
      const whole = timed.length > 0 && timed.length === words?.length;
      return { text: text.trim(), start, end, ...(whole && { words: timed }) };
    });
}

const RHYTHM: Helper<Rhythm>[] = [
  {
    program: "allin1",
    use: async (file, wav, dir) => {
      const out = join(dir, "struct");
      // prettier-ignore
      await run(file, ["-o", out, "--demix-dir", join(dir, "demix"), "--spec-dir", join(dir, "spec"), wav], { cwd: dir });
      return readAllin1(await readFile(join(out, "song.json"), "utf8"));
    },
  },
  {
    program: "beat_this",
    use: async (file, wav, dir) => {
      const out = join(dir, "song.beats");
      await run(file, [wav, "-o", out], { cwd: dir });
      return readBeats(await readFile(out, "utf8"));
    },
  },
];

const whisper = (program: string, options: string[]): Helper<SungLine[]> => ({
  program,
  use: async (file, wav, dir, language) => {
    const args = [wav, "--output_format", "json", "--output_dir", dir, ...options];
    if (language) args.push("--language", language);
    const model = process.env.LEDPLAYR_WHISPER_MODEL;
    if (model) args.push("--model", model);
    await run(file, args, { cwd: dir });
    const name = wav.replace(/^.*\//, "").replace(/\.wav$/, ".json");
    return readWhisper(await readFile(join(dir, name), "utf8"));
  },
});

const WORDS: Helper<SungLine[]>[] = [
  whisper("whisperx", []),
  whisper("whisper-ctranslate2", ["--word_timestamps", "True"]),
  whisper("whisper", ["--word_timestamps", "True"]),
];

const SPLITTER = "demucs";

/** What each program adds, for saying what could be installed */
const ADDS: Record<string, string> = {
  allin1: "tempo, beats, bars, and named sections such as verse and chorus",
  beat_this: "accurate beats and bars",
  whisperx: "the words of the song, and when each is sung",
  "whisper-ctranslate2": "the words of the song, and when each is sung",
  whisper: "the words of the song, and when each is sung",
  demucs: "the singing without the music, so the words are heard better",
  ffmpeg: "reading more kinds of audio",
};

/** Which helpers are installed, and what the others would add */
export async function helpersInstalled() {
  const found = await Promise.all(
    Object.entries(ADDS).map(async ([program, adds]) => ({
      program,
      adds,
      installed: !!(await findProgram(program)),
    })),
  );
  const list = (installed: boolean) =>
    Object.fromEntries(
      found.filter((f) => f.installed === installed).map((f) => [f.program, f.adds]),
    );
  return { installed: list(true), not_installed: list(false) };
}

const cacheDir = () =>
  join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "ledplayr-mcp");

/** Keeps what `work` gives on disk, as some helpers take many minutes for each song */
async function kept<T>(wav: Uint8Array, kind: string, work: () => Promise<T>): Promise<T> {
  const hash = createHash("sha256").update(wav).digest("hex").slice(0, 32);
  const file = join(cacheDir(), `${hash}.${kind}.json`);
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    // Not worked out yet
  }
  const result = await work();
  try {
    await mkdir(cacheDir(), { recursive: true });
    await writeFile(file, JSON.stringify(result));
  } catch (e) {
    console.error("Couldn't keep what was worked out about the song:", e);
  }
  return result;
}

export interface Helped<T> {
  result?: T;
  /** The program that worked it out */
  by?: string;
  /** What went wrong with any that were tried */
  problems: string[];
}

/** Tries each helper that's installed until one works and gives something */
async function firstThatWorks<T>(
  helpers: Helper<T>[],
  wav: Uint8Array,
  useful: (result: T) => boolean,
  prepare: (path: string, dir: string, problems: string[]) => Promise<string>,
  language?: string,
): Promise<Helped<T>> {
  const problems: string[] = [];
  for (const { program, use } of helpers) {
    const file = await findProgram(program);
    if (!file) continue;
    try {
      const kind = [program, language, process.env.LEDPLAYR_WHISPER_MODEL]
        .filter(Boolean)
        .join("-")
        .replace(/[^\w.-]/g, "_");
      const result = await kept(wav, kind, () =>
        inTempDir(async (dir, write) => {
          const path = await prepare(await write("song.wav", wav), dir, problems);
          return use(file, path, dir, language);
        }),
      );
      if (useful(result)) return { result, by: program, problems };
      problems.push(`${program} didn't find anything`);
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
    }
  }
  return { problems };
}

export const findRhythm = (wav: Uint8Array): Promise<Helped<Rhythm>> =>
  firstThatWorks(
    RHYTHM,
    wav,
    (r) => r.beats.length > 1,
    async (path) => path,
  );

/** Just the singing, if `demucs` is installed, or the song as it is */
async function singing(wav: string, dir: string, problems: string[]): Promise<string> {
  const demucs = await findProgram(SPLITTER);
  if (!demucs) return wav;
  const out = join(dir, "separated");
  try {
    await run(demucs, ["--two-stems", "vocals", "-o", out, wav], { cwd: dir });
    const [model] = await readdir(out);
    return join(out, model, "song", "vocals.wav");
  } catch (e) {
    problems.push(e instanceof Error ? e.message : String(e));
    return wav;
  }
}

export const hearWords = (wav: Uint8Array, language?: string): Promise<Helped<SungLine[]>> =>
  firstThatWorks(WORDS, wav, (lines) => lines.length > 0, singing, language);
