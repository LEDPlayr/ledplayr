import { beforeEach, expect, test, vi } from "vitest";

import { between, isBoolean, oneOf, Pref, strings } from "#lib/prefs.svelte.js";

/** A browser's storage, as a map */
function storage() {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
}
let store: ReturnType<typeof storage>;

beforeEach(() => {
  store = storage();
  vi.stubGlobal("localStorage", store);
});

test("a preference is its default until it's chosen, and is remembered once it is", () => {
  const snap = new Pref("ledplayr.test.snap", false, isBoolean);
  expect(snap.value).toBe(false);
  snap.value = true;
  expect(store.kept.get("ledplayr.test.snap")).toBe("true");
  // As the next page to open finds it
  expect(new Pref("ledplayr.test.snap", false, isBoolean).value).toBe(true);
});

test("one that's damaged, or can't be used, is the default instead", () => {
  store.setItem("ledplayr.test.units", '"furlongs"');
  expect(new Pref("ledplayr.test.units", "frames", oneOf("frames", "seconds")).value).toBe(
    "frames",
  );
  store.setItem("ledplayr.test.height", "{not json");
  expect(new Pref("ledplayr.test.height", 360, between(120, 4000)).value).toBe(360);
  store.setItem("ledplayr.test.height", "99999");
  expect(new Pref("ledplayr.test.height", 360, between(120, 4000)).value).toBe(360);
});

test("plain text kept before preferences were JSON is still read", () => {
  store.setItem("ledplayr.test.units", "seconds");
  expect(new Pref("ledplayr.test.units", "frames", oneOf("frames", "seconds")).value).toBe(
    "seconds",
  );
});

test("a renamed preference keeps what was chosen under its old name", () => {
  store.setItem("editor-preview-height", "500");
  const height = new Pref(
    "ledplayr.editor.height",
    360,
    between(120, 4000),
    "editor-preview-height",
  );
  expect(height.value).toBe(500);
  expect([...store.kept.keys()]).toEqual(["ledplayr.editor.height"]);

  // Something already under the new name wins
  store.setItem("old", "true");
  store.setItem("ledplayr.test.new", "false");
  expect(new Pref("ledplayr.test.new", true, isBoolean, "old").value).toBe(false);
  expect(store.kept.has("old")).toBe(false);
});

test("lists keep only what they should hold", () => {
  expect(strings(["a", 1, "b"])).toEqual(["a", "b"]);
  expect(strings("a")).toBeUndefined();
});
