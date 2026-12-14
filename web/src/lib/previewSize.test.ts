import { beforeEach, expect, test, vi } from "vitest";

import { MIN_PREVIEW_PX, MIN_TIMELINE_PX, PreviewSize } from "#lib/previewSize.svelte.js";

const stored = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => stored.set(key, value),
});

const prefs = await import("#lib/prefs.svelte.js");

beforeEach(() => {
  prefs.previewHeight.value = 400;
});

const pointer = (clientY: number) =>
  ({
    clientY,
    pointerId: 1,
    currentTarget: { setPointerCapture: () => {} },
  }) as unknown as PointerEvent;

test("dragging the bar changes the preview's height, which is kept when it's let go", () => {
  const size = new PreviewSize();
  size.windowHeight = 1200;
  expect(size.height).toBe(400);
  size.start(pointer(500));
  size.move(pointer(550));
  expect(size.height).toBe(450);
  expect(prefs.previewHeight.value).toBe(400);
  size.end();
  expect(prefs.previewHeight.value).toBe(450);
});

test("the preview leaves room for the timeline, and doesn't go too small", () => {
  const size = new PreviewSize();
  size.windowHeight = 600;
  expect(size.height).toBe(600 - MIN_TIMELINE_PX - 200);
  size.start(pointer(500));
  size.move(pointer(0));
  expect(size.height).toBe(MIN_PREVIEW_PX);
});

test("the arrow keys nudge it", () => {
  const size = new PreviewSize();
  size.windowHeight = 1200;
  const key = (key: string) => ({ key, preventDefault: vi.fn() }) as unknown as KeyboardEvent;
  size.nudge(key("ArrowDown"));
  expect(size.height).toBe(420);
  size.nudge(key("ArrowUp"));
  size.nudge(key("ArrowUp"));
  expect(prefs.previewHeight.value).toBe(380);
  const other = key("Enter");
  size.nudge(other);
  expect(other.preventDefault).not.toHaveBeenCalled();
});
