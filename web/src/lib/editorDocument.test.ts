import { beforeEach, expect, test, vi } from "vitest";

import { getProject, saveProject } from "#lib/client/index.js";
import { EditorDocument } from "#lib/editorDocument.svelte.js";
import { clip, project } from "#lib/testProjects.js";
import { notify } from "#lib/utils.js";

vi.mock("#lib/utils.js", () => ({ newId: () => "id", notify: vi.fn() }));
vi.mock("#lib/client/index.js", () => ({ getProject: vi.fn(), saveProject: vi.fn() }));

beforeEach(() => {
  vi.mocked(getProject).mockResolvedValue({
    data: project([clip("a", 0, 10)]),
  } as unknown as Awaited<ReturnType<typeof getProject>>);
  vi.mocked(saveProject).mockResolvedValue({} as Awaited<ReturnType<typeof saveProject>>);
  vi.mocked(notify).mockClear();
});

async function loaded() {
  const doc = new EditorDocument("Test");
  expect(await doc.load()).toBe(true);
  return doc;
}

test("a project that can't be loaded says why", async () => {
  vi.mocked(getProject).mockResolvedValue({
    error: { error: "No such project" },
  } as unknown as Awaited<ReturnType<typeof getProject>>);
  const doc = new EditorDocument("Missing");
  expect(await doc.load()).toBe(false);
  expect(doc.project).toBeUndefined();
  expect(notify).toHaveBeenCalledWith("Couldn't open Missing: No such project", "error", 8000);
});

test("changes are steps to undo and redo", async () => {
  const doc = await loaded();
  expect(doc.dirty).toBe(false);
  doc.project!.layers[0].clips[0].start_frame = 5;
  doc.commit();
  expect(doc.dirty).toBe(true);
  doc.undo();
  expect(doc.project!.layers[0].clips[0].start_frame).toBe(0);
  doc.redo();
  expect(doc.project!.layers[0].clips[0].start_frame).toBe(5);
});

test("nothing's recorded while it's held, as while a clip's dragged", async () => {
  const doc = await loaded();
  doc.project!.layers[0].clips[0].start_frame = 5;
  doc.recordChanges(true);
  expect(doc.history?.canUndo).toBe(false);
  doc.recordChanges(false);
  expect(doc.history?.canUndo).toBe(true);
});

test("saving sends the project as it is, with its length and fingerprint", async () => {
  const doc = await loaded();
  doc.project!.layers[0].clips[0].length_frames = 30;
  await doc.save();
  const body = vi.mocked(saveProject).mock.calls[0][0].body as Record<string, unknown>;
  expect(body.duration_frames).toBe(30);
  expect(body.fingerprint).toEqual(expect.any(String));
  expect(doc.dirty).toBe(false);
  expect(doc.saving).toBe(false);
});

test("a project that couldn't be saved still has changes", async () => {
  vi.mocked(saveProject).mockResolvedValue({
    error: { error: "Disk full" },
  } as unknown as Awaited<ReturnType<typeof saveProject>>);
  const doc = await loaded();
  doc.project!.layers[0].clips[0].length_frames = 30;
  await doc.save();
  expect(doc.dirty).toBe(true);
  expect(notify).toHaveBeenCalledWith("Couldn't save Test: Disk full", "error", 8000);
});
