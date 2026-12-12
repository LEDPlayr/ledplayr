/**
 * Lyrics from xLights: the timing tracks in a sequence (`.xsq`), or one exported on its
 * own (`.xtiming`). A lyrics track has rows for phrases, words and mouth shapes. A track
 * with only phrases and words has its shapes worked out from the dictionary.
 */

import type {
  Dictionary,
  LyricsTrack,
  MouthShape,
  Phrase,
  ShapeSpan,
  Timed,
  Word,
} from "#lib/lipSync.js";

import { wordAt } from "#lib/lipSync.js";
import { newId } from "#lib/utils.js";

const SHAPES = new Set<string>(["AI", "E", "O", "U", "WQ", "MBP", "FV", "L", "etc", "rest"]);

interface Mark {
  label: string;
  startMs: number;
  endMs: number;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function unescape(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (all, name: string) => {
    if (name.startsWith("#x") || name.startsWith("#X")) {
      return String.fromCodePoint(parseInt(name.slice(2), 16));
    }
    if (name.startsWith("#")) return String.fromCodePoint(parseInt(name.slice(1), 10));
    return ENTITIES[name.toLowerCase()] ?? all;
  });
}

/** A tag's attributes, with names in lower case: xLights writes `startTime` in a sequence
 * and `starttime` in a timing file */
function attributes(tag: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [, name, value] of tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) {
    found[name.toLowerCase()] = unescape(value);
  }
  return found;
}

/** Each timing track: its name, and the marks in each of its rows */
function timingTracks(xml: string): { name: string; rows: Mark[][] }[] {
  const tracks: { name: string; rows: Mark[][] }[] = [];
  // A sequence's <Element type="timing">, or a timing file's <timing>
  const opening = /<(Element|timing)\b([^>]*)>/g;
  for (const match of xml.matchAll(opening)) {
    const [whole, tag, attrs] = match;
    const named = attributes(attrs);
    if (tag === "Element" && named.type !== "timing") continue;
    if (attrs.trimEnd().endsWith("/")) continue;
    const start = (match.index ?? 0) + whole.length;
    const end = xml.indexOf(`</${tag}>`, start);
    if (end < 0) continue;
    const body = xml.slice(start, end);
    const rows = [...body.matchAll(/<EffectLayer\b[^>]*>([\s\S]*?)<\/EffectLayer>/g)].map(
      ([, layer]) =>
        [...layer.matchAll(/<Effect\b([^>]*?)\/?>/g)].map(([, effect]) => {
          const a = attributes(effect);
          return {
            label: a.label ?? "",
            startMs: Number(a.starttime),
            endMs: Number(a.endtime),
          };
        }),
    );
    // A sequence names each timing track twice: once in its list of what's shown, with no rows
    if (rows.length > 0) tracks.push({ name: named.name ?? "Lyrics", rows });
  }
  return tracks;
}

/**
 * The lyrics tracks in an xLights sequence or timing file. Only tracks with at least
 * phrases and words are lyrics: a track with one row, such as beats, is left out. Times
 * become frames of `stepTimeMs`.
 */
export function importLyrics(
  xml: string,
  stepTimeMs: number,
  dictionary: Dictionary,
): LyricsTrack[] {
  const frame = (ms: number) => Math.round(ms / stepTimeMs);
  const span = (m: Mark): Timed => ({
    start_frame: frame(m.startMs),
    length_frames: frame(m.endMs) - frame(m.startMs),
  });
  const within = (outer: Mark) => (m: Mark) =>
    m.startMs >= outer.startMs && m.endMs <= outer.endMs;

  return timingTracks(xml)
    .filter(({ rows }) => rows.length >= 2 && rows[0].length > 0)
    .map(({ name, rows: [phraseMarks, wordMarks, shapeMarks] }) => {
      const phrases: Phrase[] = phraseMarks
        .filter((p) => p.endMs > p.startMs)
        .map((p) => {
          const words: Word[] = wordMarks
            .filter(within(p))
            .map((w) => {
              if (!shapeMarks) return wordAt(w.label, span(w), dictionary);
              const shapes: ShapeSpan[] = shapeMarks
                .filter(within(w))
                .filter((s) => SHAPES.has(s.label))
                .map((s) => ({ ...span(s), shape: s.label as MouthShape }))
                .filter((s) => s.length_frames > 0);
              return { text: w.label, ...span(w), shapes };
            })
            .filter((w) => w.length_frames > 0);
          return { id: newId(), text: p.label, ...span(p), words };
        });
      return { id: newId(), name, phrases, spellings: {} };
    });
}
