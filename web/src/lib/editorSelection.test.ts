import type { SequenceProject } from "#lib/sequenceProject.js";

import { beforeEach, expect, test, vi } from "vitest";

import { describeItems, EditorSelection } from "#lib/editorSelection.svelte.js";
import { clip, project } from "#lib/testProjects.js";
import { notify } from "#lib/utils.js";

vi.mock("#lib/utils.js", () => {
  let id = 0;
  return { newId: () => `new${id++}`, notify: vi.fn() };
});

// The tests run outside a browser
const stored = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => stored.set(key, value),
});

beforeEach(() => {
  stored.clear();
  vi.mocked(notify).mockClear();
});

/** A selection in a project, with the playhead at `frame`, counting the commits */
function selecting(p: SequenceProject, frame = 0) {
  const context = { project: p, currentFrame: frame, commits: 0, commit: () => {} };
  context.commit = () => context.commits++;
  return { selection: new EditorSelection(context), context };
}

const starts = (p: SequenceProject) =>
  p.layers.map((l) => l.clips.map((c) => `${c.id}@${c.start_frame}`).join(" "));

test("what's selected is described by how many of each", () => {
  expect(describeItems(2, 0)).toBe("2 clips");
  expect(describeItems(0, 1)).toBe("1 phrase");
  expect(describeItems(1, 3)).toBe("1 clip and 3 phrases");
});

test("a click selects a clip, and with add, adds or takes it away", () => {
  const p = project([clip("a", 0, 5), clip("b", 10, 5)]);
  const { selection } = selecting(p);
  selection.selectClip("L0", p.layers[0].clips[0], false);
  expect(selection.ids).toEqual(["a"]);
  expect(selection.activeLayerId).toBe("L0");
  selection.selectClip("L0", p.layers[0].clips[1], true);
  expect(selection.ids).toEqual(["a", "b"]);
  expect(selection.text).toBe("2 clips");
  selection.selectClip("L0", p.layers[0].clips[0], true);
  expect(selection.ids).toEqual(["b"]);
  selection.pickLayer("L0");
  expect(selection.ids).toEqual([]);
});

test("clips that have gone aren't selected", () => {
  const p = project([clip("a", 0, 5)]);
  const { selection } = selecting(p);
  selection.select(["a", "gone"]);
  expect(selection.ids).toEqual(["a"]);
});

test("copied clips are pasted at the playhead, on the layer picked", () => {
  const p = project([clip("a", 0, 5)], []);
  const { selection, context } = selecting(p, 20);
  selection.select(["a"]);
  selection.copy();
  expect(notify).toHaveBeenCalledWith("Copied 1 clip", "info");
  selection.pickLayer("L1");
  selection.paste();
  expect(p.layers[1].clips.map((c) => c.start_frame)).toEqual([20]);
  // The pasted clip's selected, and that's a step to undo
  expect(selection.ids).toEqual([p.layers[1].clips[0].id]);
  expect(context.commits).toBe(1);
});

test("the clipboard is shared with other tabs", () => {
  const p = project([clip("a", 0, 5)]);
  const first = selecting(p).selection;
  first.select(["a"]);
  first.copy();
  const second = selecting(project([])).selection;
  expect(second.clipBoard).toBeUndefined();
  second.reloadClipBoard();
  expect(second.clipBoard?.clips).toHaveLength(1);
});

test("aligning starts the selected clips at the playhead, and says about any that can't", () => {
  const p = project([clip("a", 0, 5), clip("b", 12, 5)], [clip("c", 30, 5)]);
  const { selection, context } = selecting(p, 10);
  selection.select(["a", "c"]);
  selection.align("start");
  // `a` would run into `b`
  expect(starts(p)).toEqual(["a@0 b@12", "c@10"]);
  expect(context.commits).toBe(1);
  expect(notify).toHaveBeenCalledWith(expect.any(String), "warning");
});

test("deleting takes the selected clips away, as a step to undo", () => {
  const p = project([clip("a", 0, 5), clip("b", 10, 5)]);
  const { selection, context } = selecting(p);
  selection.select(["a"]);
  selection.delete();
  expect(starts(p)).toEqual(["b@10"]);
  expect(selection.ids).toEqual([]);
  expect(context.commits).toBe(1);
});

test("duplicates go straight after the clips, and are selected", () => {
  const p = project([clip("a", 0, 5)]);
  const { selection } = selecting(p);
  selection.select(["a"]);
  selection.duplicate();
  expect(starts(p)[0]).toMatch(/^a@0 \S+@5$/);
  expect(selection.ids).toHaveLength(1);
  expect(selection.ids[0]).not.toBe("a");
});
