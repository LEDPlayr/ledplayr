import { expect, test } from "vitest";

import { COALESCE_MS, History, SnapshotHistory } from "#lib/history.svelte.js";

test("history steps back and forth, and a new change clears redo", () => {
  const h = new History(1);
  h.change(2);
  h.change(3);
  h.undo();
  expect(h.current).toBe(2);
  h.redo();
  expect(h.current).toBe(3);
  h.undo();
  h.change(4);
  expect(h.canRedo).toBe(false);
  h.undoTo(1);
  expect(h.current).toBe(1);
  expect(h.dirty).toBe(false);
});

interface Doc {
  clips: number[];
}

function editing() {
  let time = 0;
  const doc: Doc = { clips: [] };
  const history = new SnapshotHistory<Doc>(doc, () => time);
  return {
    doc,
    history,
    wait: (ms: number) => (time += ms),
  };
}

test("each change that's recorded is a step, and unchanged ones are ignored", () => {
  const { doc, history } = editing();
  doc.clips.push(1);
  history.record(doc);
  history.record(doc);
  doc.clips.push(2);
  history.record(doc);

  expect(history.undo()).toEqual({ clips: [1] });
  expect(history.undo()).toEqual({ clips: [] });
  expect(history.undo()).toBeUndefined();
  expect(history.redo()).toEqual({ clips: [1] });
});

test("what undo gives back is a copy, so changing it changes nothing kept", () => {
  const { doc, history } = editing();
  doc.clips.push(1);
  history.record(doc);
  // Changing the state after recording doesn't reach what's kept either
  doc.clips.push(99);

  const restored = history.undo()!;
  restored.clips.push(5);
  expect(history.redo()).toEqual({ clips: [1] });
  expect(history.undo()).toEqual({ clips: [] });
});

test("changes in quick succession are one step", () => {
  const { doc, history, wait } = editing();
  doc.clips.push(1);
  history.record(doc, true);
  wait(COALESCE_MS / 2);
  doc.clips.push(2);
  history.record(doc, true);
  wait(COALESCE_MS * 2);
  doc.clips.push(3);
  history.record(doc, true);

  expect(history.undo()).toEqual({ clips: [1, 2] });
  expect(history.undo()).toEqual({ clips: [] });
});

test("a change that isn't coalesced is its own step, however soon it comes", () => {
  const { doc, history } = editing();
  doc.clips.push(1);
  history.record(doc, true);
  doc.clips.push(2);
  history.record(doc);
  doc.clips.push(3);
  history.record(doc, true);

  expect(history.undo()).toEqual({ clips: [1, 2] });
  expect(history.undo()).toEqual({ clips: [1] });
});

test("saving marks what was recorded before it, even if editing goes on", () => {
  const { doc, history } = editing();
  expect(history.dirty).toBe(false);
  doc.clips.push(1);
  history.record(doc, true);
  expect(history.dirty).toBe(true);

  const saving = history.checkpoint();
  doc.clips.push(2);
  history.record(doc, true);
  history.markSaved(saving);
  expect(history.dirty).toBe(true);

  history.undo();
  expect(history.dirty).toBe(false);
});

test("a change straight after saving doesn't join the saved step", () => {
  const { doc, history } = editing();
  doc.clips.push(1);
  history.record(doc, true);
  history.markSaved(history.checkpoint());
  doc.clips.push(2);
  history.record(doc, true);

  expect(history.undo()).toEqual({ clips: [1] });
  expect(history.dirty).toBe(false);
});
