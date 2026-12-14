import type { Color } from "#lib/client/index.js";
import type { DisplayNode, LayoutIndex } from "#lib/layout.js";
import type { Clip, ImportedClipEffect, SequenceProject } from "#lib/sequenceProject.js";

import { writable } from "svelte/store";

import { getSequenceFrames, getSequenceMeta } from "#lib/client/index.js";
import { isImported } from "#lib/sequenceProject.js";

/** Frames are fetched this many at a time */
const CHUNK = 500;

interface Source {
  stepTimeMs: number;
  frameCount: number;
  /** Channels in each frame, which is every light in the layout */
  frameSize: number;
  chunks: Map<number, Uint8Array>;
}

/** Frames of sequences, in layout order. They're only right for one revision of
 * the layout, so that's part of the key. */
const sources = new Map<string, Source>();
const loading = new Map<string, Promise<void>>();
/** Changes whenever more frames arrive, so previews can draw them */
export const importedFrames = writable(0);

const keyOf = (index: LayoutIndex, sequence: string) => `${index.layout.revision}:${sequence}`;

/** Where each light's channels start in a frame, and how many it has */
const channelsCache = new WeakMap<LayoutIndex, { offsets: Int32Array; counts: Int32Array }>();
function channelsOf(index: LayoutIndex) {
  let found = channelsCache.get(index);
  if (!found) {
    const counts = Int32Array.from(
      index.layout.models.flatMap((m) =>
        Array<number>(m.nodes.length).fill(m.channels_per_node),
      ),
    );
    const offsets = new Int32Array(counts.length);
    counts.forEach((c, i) => {
      if (i + 1 < counts.length) offsets[i + 1] = offsets[i] + c;
    });
    found = { offsets, counts };
    channelsCache.set(index, found);
  }
  return found;
}

const frameSizeOf = (index: LayoutIndex) =>
  index.layout.models.reduce((total, m) => total + m.nodes.length * m.channels_per_node, 0);

/** Keep some frames of a sequence. `data` is whole frames, one after another. */
export function storeFrames(
  index: LayoutIndex,
  sequence: string,
  meta: { stepTimeMs: number; frameCount: number },
  start: number,
  data: Uint8Array,
) {
  const key = keyOf(index, sequence);
  const frameSize = frameSizeOf(index);
  const source = sources.get(key) ?? { ...meta, frameSize, chunks: new Map() };
  sources.set(key, source);
  source.chunks.set(Math.floor(start / CHUNK), data);
  importedFrames.update((n) => n + 1);
}

/** Which frame of the sequence a clip shows, `into` frames from its start */
function sourceFrame(
  into: number,
  clip: { speed: number; offset_ms: number },
  stepTimeMs: number,
  sourceStepTimeMs: number,
): number {
  const ms = into * stepTimeMs * clip.speed + clip.offset_ms;
  // Allow for rounding, so the same step times give the same frames
  return Math.floor(ms / sourceStepTimeMs + 1e-6);
}

/** The colours of some lights on a frame of an imported clip. Off if they haven't
 * been fetched, or the sequence doesn't have them. */
export function importedColors(
  clip: Clip,
  effect: ImportedClipEffect,
  nodes: DisplayNode[],
  frame: number,
  stepTimeMs: number,
  index: LayoutIndex,
): Color[] {
  const off = () => nodes.map(() => ({ r: 0, g: 0, b: 0 }));
  const source = sources.get(keyOf(index, effect.sequence));
  if (!source) return off();
  const span = { speed: clip.speed, offset_ms: effect.offset_ms };
  const at = sourceFrame(frame - clip.start_frame, span, stepTimeMs, source.stepTimeMs);
  if (at < 0 || at >= source.frameCount) return off();
  const chunk = source.chunks.get(Math.floor(at / CHUNK));
  if (!chunk) return off();

  const base = (at % CHUNK) * source.frameSize;
  const { offsets, counts } = channelsOf(index);
  return nodes.map(({ node }) => {
    const o = base + offsets[node];
    if (counts[node] >= 3)
      return { r: chunk[o] ?? 0, g: chunk[o + 1] ?? 0, b: chunk[o + 2] ?? 0 };
    const v = chunk[o] ?? 0;
    return { r: v, g: v, b: v };
  });
}

async function fetchChunk(index: LayoutIndex, sequence: string, chunk: number) {
  const key = `${keyOf(index, sequence)}#${chunk}`;
  let request = loading.get(key);
  if (!request) {
    request = (async () => {
      const filename = { filename: sequence };
      const { data: meta } = await getSequenceMeta({ path: filename });
      if (!meta) return;
      const start = chunk * CHUNK;
      const { data, response } = await getSequenceFrames({
        path: filename,
        query: { start, count: CHUNK },
        parseAs: "arrayBuffer",
      });
      // The layout's changed since the page was loaded, so these won't line up
      const revision = Number(response?.headers.get("x-layout-revision"));
      if (!(data instanceof ArrayBuffer) || revision !== index.layout.revision) return;
      const frames = { stepTimeMs: meta.step_time_ms, frameCount: meta.frame_count };
      storeFrames(index, sequence, frames, start, new Uint8Array(data));
    })().finally(() => loading.delete(key));
    loading.set(key, request);
  }
  await request;
}

/** What an imported clip shows, wherever it is on the timeline */
export interface ImportedSpan {
  sequence: string;
  offset_ms: number;
  speed: number;
  length_frames: number;
}

/** The spans of sequences a project's imported clips show, each once. Moving a clip
 * doesn't change them, so the frames aren't looked for again while it's dragged. */
export function importedSpans(project: SequenceProject): ImportedSpan[] {
  const spans = new Map<string, ImportedSpan>();
  for (const clip of project.layers.flatMap((l) => l.clips)) {
    const effect = clip.effect;
    if (!isImported(effect)) continue;
    const span = {
      sequence: effect.sequence,
      offset_ms: effect.offset_ms,
      speed: clip.speed,
      length_frames: clip.length_frames,
    };
    spans.set(JSON.stringify(span), span);
  }
  return [...spans.values()];
}

/** Fetch every frame a project's imported clips show. `onProgress` gets the fraction
 * done. */
export async function loadImportedFrames(
  project: SequenceProject,
  index: LayoutIndex,
  onProgress: (fraction: number) => void = () => {},
): Promise<void> {
  await loadSpans(importedSpans(project), project.step_time_ms, index, onProgress);
}

/** Fetch every frame some spans of sequences show, on a project of `stepTimeMs` */
export async function loadSpans(
  spans: ImportedSpan[],
  stepTimeMs: number,
  index: LayoutIndex,
  onProgress: (fraction: number) => void = () => {},
): Promise<void> {
  const wanted = new Map<string, Set<number>>();
  // Each sequence's details, asked for once however many spans show it
  const metas = new Map<string, ReturnType<typeof getSequenceMeta>>();
  for (const span of spans) {
    let request = metas.get(span.sequence);
    if (!request) {
      request = getSequenceMeta({ path: { filename: span.sequence } });
      metas.set(span.sequence, request);
    }
    const { data: meta } = await request;
    if (!meta) continue;
    const ends = [0, span.length_frames - 1].map((f) =>
      sourceFrame(f, span, stepTimeMs, meta.step_time_ms),
    );
    const first = Math.max(0, Math.min(...ends));
    const last = Math.min(meta.frame_count - 1, Math.max(...ends));
    const chunks = wanted.get(span.sequence) ?? new Set();
    for (let c = Math.floor(first / CHUNK); c <= Math.floor(last / CHUNK); c++) {
      if (!sources.get(keyOf(index, span.sequence))?.chunks.has(c)) chunks.add(c);
    }
    wanted.set(span.sequence, chunks);
  }

  const all = [...wanted].flatMap(([sequence, chunks]) =>
    [...chunks].map((c) => ({ sequence, c })),
  );
  let done = 0;
  // One at a time, in order, so the start of each is ready first
  for (const { sequence, c } of all) {
    await fetchChunk(index, sequence, c);
    onProgress(++done / all.length);
  }
}
