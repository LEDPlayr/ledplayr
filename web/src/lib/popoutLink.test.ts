import type { PopoutMessage } from "#lib/popout.js";

import { afterEach, expect, test, vi } from "vitest";

import { PopoutLink } from "#lib/popoutLink.svelte.js";
import { project } from "#lib/testProjects.js";

// The pop-out's end of the channel
const popout = new BroadcastChannel("ledplayr-popout-Test");
const heard: PopoutMessage[] = [];
popout.onmessage = (e: MessageEvent<PopoutMessage>) => heard.push(e.data);

const opened = vi.fn();
const link = new PopoutLink("Test", "/editor/Test/popout", opened);

/** Messages go between channels after the current task */
const delivered = () => new Promise((resolve) => setTimeout(resolve, 10));

afterEach(() => {
  heard.length = 0;
});

test("a pop-out saying it's open is popped out, and is told where the playhead is", async () => {
  expect(link.poppedOut).toBe(false);
  popout.postMessage({ type: "open" });
  await delivered();
  expect(link.poppedOut).toBe(true);
  // Only as it opens, not on each heartbeat
  popout.postMessage({ type: "open" });
  await delivered();
  expect(opened).toHaveBeenCalledOnce();
});

test("the project goes to the pop-out", async () => {
  link.sendProject(project());
  await delivered();
  expect(heard).toEqual([{ type: "project", project: project() }]);
});

test("bringing the preview back asks the pop-out to close", async () => {
  link.bringBack();
  expect(link.poppedOut).toBe(false);
  await delivered();
  expect(heard).toEqual([{ type: "close" }]);
});

test("a pop-out that's closed isn't popped out", async () => {
  popout.postMessage({ type: "open" });
  await delivered();
  popout.postMessage({ type: "closed" });
  await delivered();
  expect(link.poppedOut).toBe(false);
});

test("a pop-out that's stopped saying it's open has gone", async () => {
  popout.postMessage({ type: "open" });
  await delivered();
  link.clock = Date.now() + 10_000;
  expect(link.poppedOut).toBe(false);
});

test("the editor says hello, keeps saying it's open, and says when it closes", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  const stop = link.start();
  vi.advanceTimersByTime(1000);
  stop();
  vi.useRealTimers();
  await delivered();
  expect(heard.map((m) => m.type)).toEqual(["hello", "editor", "editorClosed"]);
  popout.close();
});
