import type { Layout } from "#lib/client/index.js";
import type { ClipEffect, SequenceProject } from "#lib/sequenceProject.js";

import { expect, test, vi } from "vitest";

import { getSequenceFrames, getSequenceMeta } from "#lib/client/index.js";
import { importedSpans, loadImportedFrames } from "#lib/importedFrames.js";
import { indexLayout } from "#lib/layout.js";
import { patternsWanted } from "#lib/patterns.js";
import { previewKeys } from "#lib/previewLoaders.svelte.js";
import { clip, project } from "#lib/testProjects.js";

vi.mock("#lib/client/index.js", () => ({
  getSequenceMeta: vi.fn(),
  getSequenceFrames: vi.fn(),
  getTestPattern: vi.fn(),
  listPictures: vi.fn(),
}));
vi.mock("#lib/utils.js", () => ({ rotate: <T>(a: T[]) => a }));

const model = (id: string, lights: number): Layout["models"][number] => ({
  id,
  name: id,
  channels_per_node: 3,
  nodes: Array.from({ length: lights }, () => [0, 0, 0]),
  strands: [lights],
  placement: { position: [0, 0, 0], rotation: [0, 0, 0] },
  submodels: [],
});
const index = indexLayout({
  version: 1,
  revision: 3,
  controllers: [],
  groups: [],
  models: [model("a", 2), model("b", 5)],
});

const imported = (sequence: string, offset_ms = 0): ClipEffect => ({
  kind: "imported",
  sequence,
  offset_ms,
});
const effect = (name: string, params: Record<string, unknown>): ClipEffect => ({
  kind: "effect",
  effect: name,
  dimension: "any",
  params,
  projection_scene: null,
});

/** A project with an imported clip, a pattern and a picture */
function showing(): SequenceProject {
  const p = project(
    [clip("a", 0, 40, imported("show.fseq")), clip("b", 50, 40, imported("show.fseq"))],
    [clip("c", 0, 10, effect("pattern", { pattern: "rainbow" }))],
    [clip("d", 0, 10, effect("picture", { picture: "star.gif" }))],
  );
  p.layers[1].target = { type: "model", model_id: "b" };
  return p;
}

test("moving a clip about changes nothing the preview fetches", () => {
  const p = showing();
  const before = previewKeys(p, index);
  for (const layer of p.layers) for (const c of layer.clips) c.start_frame += 7;
  expect(previewKeys(p, index)).toEqual(before);
});

test("what a clip shows, and how much of it, changes what's fetched", () => {
  const p = showing();
  const before = previewKeys(p, index);

  p.layers[0].clips[0].length_frames = 60;
  const longer = previewKeys(p, index);
  expect(longer.imported).not.toBe(before.imported);
  expect(longer.patterns).toBe(before.patterns);

  p.layers[1].target = { type: "all" };
  expect(previewKeys(p, index).patterns).not.toBe(before.patterns);

  p.layers[2].clips[0].effect = effect("picture", { picture: "moon.png" });
  expect(previewKeys(p, index).pictures).toBe(JSON.stringify(["moon.png"]));
});

test("a new layout revision fetches the frames again, as they're in layout order", () => {
  const p = showing();
  const other = indexLayout({ ...index.layout, revision: 4 });
  expect(previewKeys(p, other).imported).not.toBe(previewKeys(p, index).imported);
});

test("clips showing the same part of a sequence are one span", () => {
  const p = showing();
  expect(importedSpans(p)).toEqual([
    { sequence: "show.fseq", offset_ms: 0, speed: 1, length_frames: 40 },
  ]);
  p.layers[0].clips[1].speed = 2;
  expect(importedSpans(p)).toHaveLength(2);
});

test("patterns are fetched once for each length they're shown at, model by model", () => {
  const p = showing();
  p.layers[0].clips.push(clip("e", 100, 10, effect("pattern", { pattern: "rainbow" })));
  p.layers[1].clips.push(clip("f", 20, 10, effect("pattern", { pattern: "rainbow" })));
  expect(patternsWanted(p, index)).toEqual([
    { pattern: "rainbow", length: 2 },
    { pattern: "rainbow", length: 5 },
  ]);
});

test("the frames fetched are the chunks the spans show", async () => {
  vi.mocked(getSequenceMeta).mockResolvedValue({
    data: { step_time_ms: 25, frame_count: 2000 },
  } as unknown as Awaited<ReturnType<typeof getSequenceMeta>>);
  vi.mocked(getSequenceFrames).mockResolvedValue({
    data: new ArrayBuffer(0),
    response: new Response(null, { headers: { "x-layout-revision": "3" } }),
  } as unknown as Awaited<ReturnType<typeof getSequenceFrames>>);
  const p = project([clip("a", 300, 100, imported("show.fseq", 12_000))]);
  await loadImportedFrames(p, index);
  // 12s in is frame 480, and it goes on into the next chunk of 500
  expect(vi.mocked(getSequenceFrames).mock.calls.map((c) => c[0].query?.start)).toEqual([
    0, 500,
  ]);
});
