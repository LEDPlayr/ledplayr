import type { Layout } from "#lib/client/index.js";
import type { Layer, SequenceProject } from "#lib/sequenceProject.js";

import { expect, test, vi } from "vitest";

import { emptyAudioEnvelope } from "#lib/audioEnvelope.js";
import { storeFrames } from "#lib/importedFrames.js";
import { indexLayout } from "#lib/layout.js";
import { composite } from "#lib/sequenceCompositor.js";

vi.mock("#lib/client/index.js", () => ({}));
vi.mock("#lib/utils.js", () => ({ rotate: <T>(a: T[]) => a }));

const model = (id: string, lights: number, channels = 3): Layout["models"][number] => ({
  id,
  name: id,
  channels_per_node: channels,
  nodes: Array.from({ length: lights }, () => [0, 0, 0]),
  strands: [lights],
  placement: { position: [0, 0, 0], rotation: [0, 0, 0] },
  submodels: [],
});
const layout: Layout = {
  version: 1,
  revision: 3,
  controllers: [],
  groups: [],
  models: [model("a", 2), model("b", 1), model("c", 1, 1)],
};
const index = indexLayout(layout);

// Frame n has every channel set to n + 1. The last light only has one channel.
const frames = new Uint8Array(4 * 10).map((_, i) => Math.floor(i / 10) + 1);
storeFrames(index, "show.fseq", { stepTimeMs: 25, frameCount: 4 }, 0, frames);

const layer = (target: Layer["target"], effect: Layer["clips"][number]["effect"]): Layer => ({
  id: "l",
  target,
  blend_mode: "normal",
  opacity: 100,
  clips: [{ id: "c", start_frame: 0, length_frames: 10, speed: 1, effect }],
});
const imported = layer(
  { type: "all" },
  { kind: "imported", sequence: "show.fseq", offset_ms: 0 },
);
const project = (layers: Layer[], step_time_ms = 25): SequenceProject => ({
  version: 1,
  name: "p",
  step_time_ms,
  duration_frames: 10,
  audio_clips: [],
  lyrics: [],
  layers,
});
const shown = (p: SequenceProject, frame: number) =>
  composite(p, index, {}, {}, frame, emptyAudioEnvelope(10)).map((c) => c.r);

test("an imported clip shows the sequence's frames", () => {
  expect(shown(project([imported]), 0)).toEqual([1, 1, 1, 1]);
  expect(shown(project([imported]), 2)).toEqual([3, 3, 3, 3]);
  // Past its end
  expect(shown(project([imported]), 6)).toEqual([0, 0, 0, 0]);
});

test("layers above replace some of it", () => {
  const solid = layer(
    { type: "model", model_id: "b" },
    {
      kind: "effect",
      effect: "solid",
      dimension: "any",
      params: { color: { r: 200, g: 0, b: 0 } },
      projection_scene: null,
    },
  );
  expect(shown(project([imported, solid]), 1)).toEqual([2, 2, 200, 2]);
});

test("it can start part-way through, at a different step time", () => {
  const later = layer(
    { type: "all" },
    { kind: "imported", sequence: "show.fseq", offset_ms: 25 },
  );
  // Each frame of the project is two of the sequence
  expect(shown(project([later], 50), 1)).toEqual([4, 4, 4, 4]);
  expect(
    shown(project([{ ...later, clips: [{ ...later.clips[0], speed: 0.5 }] }], 50), 2),
  ).toEqual([4, 4, 4, 4]);
});

test("frames from another revision of the layout aren't used", () => {
  const other = indexLayout({ ...layout, revision: 4 });
  const colors = composite(project([imported]), other, {}, {}, 0, emptyAudioEnvelope(1));
  expect(colors.map((c) => c.r)).toEqual([0, 0, 0, 0]);
});
