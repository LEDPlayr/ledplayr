/**
 * Selecting clips by dragging a box over them on the timeline's empty space.
 */
import type { Timed } from "#lib/lipSync.js";
import type { Layer } from "#lib/sequenceProject.js";

/** Two corners, in pixels on the lanes, either way round */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Where the layers' rows are on the lanes */
export interface Rows {
  /** The top of the first layer's row */
  top: number;
  /** How tall each layer's row is */
  rowPx: number;
  pxPerFrame: number;
}

/** The ids of the things the box touches, from rows of them `rowPx` high from `top` down */
export function itemsInBox(
  rows: (Timed & { id: string })[][],
  box: Box,
  { top, rowPx, pxPerFrame }: Rows,
): string[] {
  const left = Math.min(box.x0, box.x1);
  const right = Math.max(box.x0, box.x1);
  const upper = Math.min(box.y0, box.y1);
  const lower = Math.max(box.y0, box.y1);

  return rows.flatMap((items, i) => {
    const rowTop = top + i * rowPx;
    if (lower <= rowTop || upper >= rowTop + rowPx) return [];
    return items
      .filter((item) => {
        const start = item.start_frame * pxPerFrame;
        const end = (item.start_frame + item.length_frames) * pxPerFrame;
        return right > start && left < end;
      })
      .map((item) => item.id);
  });
}

/** The clips the box touches, in the order they're in the layers */
export const clipsInBox = (layers: Layer[], box: Box, rows: Rows) =>
  itemsInBox(
    layers.map((l) => l.clips),
    box,
    rows,
  );

/**
 * The selection once the box is let go: just what's in it, or with Shift what was
 * selected and what's in it, or with Ctrl what was selected with what's in it flipped.
 */
export type BoxMode = "replace" | "add" | "toggle";

export function boxSelection(before: string[], boxed: string[], mode: BoxMode): string[] {
  if (mode === "replace") return boxed;
  if (mode === "add") return [...before, ...boxed.filter((id) => !before.includes(id))];
  return [
    ...before.filter((id) => !boxed.includes(id)),
    ...boxed.filter((id) => !before.includes(id)),
  ];
}
