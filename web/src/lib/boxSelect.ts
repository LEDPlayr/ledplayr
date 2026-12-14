/**
 * Selecting clips by dragging a box over them on the timeline's empty space.
 */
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

/** The clips the box touches, in the order they're in the layers */
export function clipsInBox(
  layers: Layer[],
  box: Box,
  { top, rowPx, pxPerFrame }: Rows,
): string[] {
  const left = Math.min(box.x0, box.x1);
  const right = Math.max(box.x0, box.x1);
  const upper = Math.min(box.y0, box.y1);
  const lower = Math.max(box.y0, box.y1);

  return layers.flatMap((layer, i) => {
    const rowTop = top + i * rowPx;
    if (lower <= rowTop || upper >= rowTop + rowPx) return [];
    return layer.clips
      .filter((c) => {
        const start = c.start_frame * pxPerFrame;
        const end = (c.start_frame + c.length_frames) * pxPerFrame;
        return right > start && left < end;
      })
      .map((c) => c.id);
  });
}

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
