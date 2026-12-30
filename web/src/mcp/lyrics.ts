/** Lyrics with times, from LRCLIB or a program that heard them, as a project's lyrics */
import type { Dictionary, LyricsTrack, Phrase } from "#lib/lipSync.js";

import { keyOf, phraseAt, unknownWords, wordAt, wordsIn } from "#lib/lipSync.js";
import { newId } from "#lib/utils.js";

/** A line of a song, in seconds */
export interface SungLine {
  text: string;
  start: number;
  end: number;
  words?: { text: string; start: number; end: number }[];
}

/** How long the last line is taken to be, as LRC only says when lines start */
const LAST_LINE = 4;

/**
 * Reads LRC, where each line is a time and what's sung then: `[01:02.50]Jingle bells`.
 * A line ends when the next starts, and one with no words is a gap.
 */
export function readLrc(lrc: string): SungLine[] {
  const lines = lrc.split("\n").flatMap((line) => {
    const times = [...line.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    const text = line
      .replace(/\[[^\]]*\]|<[^>]*>/g, " ")
      .trim()
      .replace(/\s+/g, " ");
    return times.map(([, minutes, seconds]) => ({
      text,
      start: Number(minutes) * 60 + Number(seconds.replace(":", ".")),
    }));
  });
  lines.sort((a, b) => a.start - b.start);
  return lines
    .map((line, i) => ({ ...line, end: lines[i + 1]?.start ?? line.start + LAST_LINE }))
    .filter((line) => wordsIn(line.text).length > 0 && line.end > line.start);
}

export interface FoundLyrics {
  track: string;
  artist: string;
  album?: string;
  duration: number;
  /** With times, if somebody's added them */
  lines?: SungLine[];
  text?: string;
}

/** Looks a song up on https://lrclib.net, which is free and needs no account */
export async function lookUpLyrics(track: string, artist?: string): Promise<FoundLyrics[]> {
  const url = new URL("https://lrclib.net/api/search");
  url.searchParams.set("track_name", track);
  if (artist) url.searchParams.set("artist_name", artist);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { "User-Agent": "LEDPlayr (https://github.com/LEDPlayr/ledplayr)" },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new Error(`lrclib.net couldn't be reached: ${e instanceof Error ? e.message : e}`, {
      cause: e,
    });
  }
  if (!response.ok) throw new Error(`lrclib.net answered with ${response.status}`);
  const found = (await response.json()) as {
    trackName: string;
    artistName: string;
    albumName?: string | null;
    duration: number;
    plainLyrics?: string | null;
    syncedLyrics?: string | null;
  }[];
  return found
    .map((f) => ({
      track: f.trackName,
      artist: f.artistName,
      album: f.albumName ?? undefined,
      duration: f.duration,
      lines: f.syncedLyrics ? readLrc(f.syncedLyrics) : undefined,
      text: f.syncedLyrics ? undefined : (f.plainLyrics ?? undefined),
    }))
    .sort((a, b) => Number(!!b.lines) - Number(!!a.lines));
}

/**
 * Lines as a track of a project's lyrics. Lines with no times for their words, or with
 * times for a different number of words, have them spread evenly.
 */
export function lyricsTrack(
  name: string,
  lines: SungLine[],
  stepTimeMs: number,
  dictionary: Dictionary,
  spellings: Record<string, string> = {},
): { track: LyricsTrack; unknown: string[] } {
  const spelt = Object.fromEntries(Object.entries(spellings).map(([w, s]) => [keyOf(w), s]));
  const at = (seconds: number) => Math.max(0, Math.round((seconds * 1000) / stepTimeMs));
  const sorted = [...lines].sort((a, b) => a.start - b.start);

  const phrases = sorted.map((line, i): Phrase => {
    const start = at(line.start);
    // Lines can't overlap, and what heard them may think they do
    const end = Math.min(at(line.end), sorted[i + 1] ? at(sorted[i + 1].start) : Infinity);
    if (end <= start) {
      throw new Error(`"${line.text}" has no time to be sung: it ends or the next line starts`);
    }
    const span = { start_frame: start, length_frames: end - start };
    const words = wordsIn(line.text);
    if (words.length === 0) throw new Error(`The line at ${line.start} s has no words`);
    const phrase = phraseAt(line.text, span, dictionary, spelt);
    const timed = line.words;
    if (timed?.length !== words.length) return phrase;

    let from = start;
    phrase.words = timed.flatMap((word, n) => {
      const first = Math.min(end, Math.max(from, at(word.start)));
      const last = Math.min(end, Math.max(first + 1, at(word.end)));
      if (last <= first) return [];
      from = last;
      const when = { start_frame: first, length_frames: last - first };
      return [wordAt(words[n], when, dictionary, spelt)];
    });
    return phrase;
  });

  const unknown = new Set(phrases.flatMap((p) => unknownWords(p, dictionary, spelt)));
  return { track: { id: newId(), name, phrases, spellings: spelt }, unknown: [...unknown] };
}
