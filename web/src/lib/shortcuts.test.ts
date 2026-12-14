import { expect, test } from "vitest";

import { isPlayKey, TEXT_ENTRY } from "#lib/shortcuts.js";

/** A key pressed on something that is, or isn't, a field for typing in */
const press = (typing: boolean, init: Partial<KeyboardEvent> = {}) =>
  ({
    key: " ",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    target: { matches: (selector: string) => selector === TEXT_ENTRY && typing },
    ...init,
  }) as unknown as KeyboardEvent;

test("space plays, except when it's typed", () => {
  expect(isPlayKey(press(false))).toBe(true);
  expect(isPlayKey(press(true))).toBe(false);
  expect(isPlayKey(press(false, { target: null }))).toBe(true);
});

test("space with Ctrl or another key held isn't play", () => {
  expect(isPlayKey(press(false, { ctrlKey: true }))).toBe(false);
  expect(isPlayKey(press(false, { metaKey: true }))).toBe(false);
  expect(isPlayKey(press(false, { altKey: true }))).toBe(false);
  expect(isPlayKey(press(false, { key: "a" }))).toBe(false);
});

test("toggles and sliders aren't for typing in", () => {
  expect(TEXT_ENTRY).toMatch(/:not\(.*\[type=checkbox\].*\[type=range\]/);
});
