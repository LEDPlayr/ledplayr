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
