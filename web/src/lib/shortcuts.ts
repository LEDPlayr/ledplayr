/** Typing in a field, where keys do what they usually do */
export function isTyping(e: KeyboardEvent): boolean {
  return e.target instanceof HTMLElement && e.target.matches("input, select, textarea");
}

export type HistoryKey = "undo" | "redo" | "save";

/** Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y, and Ctrl+S, or with Cmd on a Mac */
export function historyKey(e: KeyboardEvent): HistoryKey | undefined {
  if (!(e.ctrlKey || e.metaKey)) return undefined;
  const key = e.key.toLowerCase();
  if (key === "z") return e.shiftKey ? "redo" : "undo";
  if (key === "y") return "redo";
  if (key === "s") return "save";
  return undefined;
}

/** Fields that take Space as a character, unlike a toggle or a slider */
export const TEXT_ENTRY =
  "textarea, select, input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=color])";

/**
 * Space, which plays and pauses. Not while typing, but it is after clicking a toggle,
 * so it doesn't flip that toggle again.
 */
export function isPlayKey(e: KeyboardEvent): boolean {
  if (e.key !== " " || e.ctrlKey || e.metaKey || e.altKey) return false;
  const target = e.target as { matches?: (selector: string) => boolean } | null;
  return !target?.matches?.(TEXT_ENTRY);
}
