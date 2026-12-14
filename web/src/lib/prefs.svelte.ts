/**
 * What this browser remembers: choices that belong to the person rather than a project,
 * kept as they were last left. Each is declared here, once, with the key it's kept under,
 * what it is until it's chosen, and how to read what was kept, so one that's damaged or
 * from an older version is the default instead.
 *
 * The copied clips aren't here: they're data, and `clipEdit.ts` keeps them.
 */
import type { RulerUnits } from "#lib/timecode.js";

/** Turns what was kept back into a value, or `undefined` if it can't be used */
type Read<T> = (kept: unknown) => T | undefined;

export class Pref<T> {
  #value: T = $state() as T;

  constructor(
    /** What it's kept under: `ledplayr.<where it's used>.<what it is>` */
    readonly key: string,
    /** What it is until it's chosen */
    readonly fallback: T,
    readonly read: Read<T>,
    /** What it was kept under before, if it's been renamed, so it isn't forgotten */
    formerly?: string,
  ) {
    if (formerly) moveKept(formerly, key);
    this.#value = this.#load();
    // Chosen in another tab
    globalThis.addEventListener?.("storage", (e: StorageEvent) => {
      if (e.key === key) this.#value = this.#load();
    });
  }

  #load(): T {
    let raw: string | null | undefined;
    try {
      raw = globalThis.localStorage?.getItem(this.key);
    } catch {
      // Storage that's turned off
    }
    if (raw === null || raw === undefined) return this.fallback;
    let kept: unknown = raw;
    try {
      kept = JSON.parse(raw);
    } catch {
      // Kept as plain text, before preferences were kept as JSON
    }
    return this.read(kept) ?? this.fallback;
  }

  get value(): T {
    return this.#value;
  }

  set value(value: T) {
    this.#value = value;
    try {
      globalThis.localStorage?.setItem(this.key, JSON.stringify(value));
    } catch {
      // Full, or turned off: it's remembered until the page is closed
    }
  }
}

/** Moves what's kept under `from` to `to`, unless something's already there */
function moveKept(from: string, to: string) {
  try {
    const kept = globalThis.localStorage?.getItem(from);
    if (kept === null || kept === undefined) return;
    if (localStorage.getItem(to) === null) localStorage.setItem(to, kept);
    localStorage.removeItem(from);
  } catch {
    // Storage that's turned off
  }
}

// --- Readers ---

export const isBoolean: Read<boolean> = (kept) =>
  typeof kept === "boolean" ? kept : undefined;

export const oneOf =
  <T extends string>(...values: T[]): Read<T> =>
  (kept) =>
    values.find((v) => v === kept);

export const between =
  (min: number, max: number): Read<number> =>
  (kept) =>
    typeof kept === "number" && kept >= min && kept <= max ? kept : undefined;

export const strings: Read<string[]> = (kept) =>
  Array.isArray(kept) ? kept.filter((s) => typeof s === "string") : undefined;

// --- What's remembered ---

/** Light or dark, or `null` to follow the computer. `app.html` reads it too, before the
 * page has loaded, so it never flashes the wrong one. */
export const darkMode = new Pref<boolean | null>(
  "ledplayr.theme.dark",
  null,
  (kept) => (typeof kept === "boolean" ? kept : null),
  "darkMode",
);

/** Whether clips snap as they're dragged in the sequence editor */
export const snap = new Pref(
  "ledplayr.editor.snap",
  false,
  (kept) => (kept === "on" ? true : isBoolean(kept)),
  "editor-snap",
);

/** What the sequence editor's ruler counts in */
export const rulerUnits = new Pref<RulerUnits>(
  "ledplayr.editor.rulerUnits",
  "frames",
  oneOf("frames", "seconds"),
  "editor-ruler-units",
);

/** How tall the sequence editor's preview is, in pixels */
export const previewHeight = new Pref(
  "ledplayr.editor.previewHeight",
  360,
  between(120, 4000),
  "editor-preview-height",
);

/** The LEDPlayrs the Sync page has compared with, the latest first */
export const syncAddresses = new Pref("ledplayr.sync.addresses", [] as string[], strings);
