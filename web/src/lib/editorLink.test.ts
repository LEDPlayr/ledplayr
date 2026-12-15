import type { PopoutMessage } from "#lib/popout.js";

import { afterEach, expect, test, vi } from "vitest";

import { EditorLink } from "#lib/editorLink.svelte.js";
import { project } from "#lib/testProjects.js";

// The editor's end of the channel
const editor = new BroadcastChannel("ledplayr-popout-Test");
const heard: PopoutMessage[] = [];
editor.onmessage = (e: MessageEvent<PopoutMessage>) => heard.push(e.data);

const projects = vi.fn();
const closed = vi.fn();
const link = new EditorLink("Test", projects, closed);

/** Messages go between channels after the current task */
const delivered = () => new Promise((resolve) => setTimeout(resolve, 10));

afterEach(() => {
  heard.length = 0;
});

test("the editor's open as the pop-out opens, until it's had time to say so", () => {
  expect(link.editorOpen).toBe(true);
  link.clock = Date.now() + 10_000;
  expect(link.editorOpen).toBe(false);
});

test("an editor saying hello is told the pop-out's open", async () => {
  editor.postMessage({ type: "hello" });
  await delivered();
  expect(link.editorOpen).toBe(true);
  // Its answer goes back the same way
  await delivered();
  expect(heard).toEqual([{ type: "open" }]);
});

test("the project the editor sends is shown, and is newer than the saved one", async () => {
  expect(link.fromEditor).toBe(false);
  editor.postMessage({ type: "project", project: project() });
  await delivered();
  expect(projects).toHaveBeenCalledWith(project());
  expect(link.fromEditor).toBe(true);
});

test("the editor can close the pop-out", async () => {
  editor.postMessage({ type: "close" });
  await delivered();
  expect(closed).toHaveBeenCalledOnce();
});

test("an editor that's closed isn't open", async () => {
  editor.postMessage({ type: "editor" });
  await delivered();
  expect(link.editorOpen).toBe(true);
  editor.postMessage({ type: "editorClosed" });
  await delivered();
  expect(link.editorOpen).toBe(false);
});
