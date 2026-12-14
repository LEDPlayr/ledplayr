/**
 * Scrolling the timeline while something is dragged near its edge, so a clip can be
 * dragged further than can be seen.
 */

/** How near an edge, in pixels, the pointer starts it scrolling */
export const EDGE_PX = 40;
/** The most it scrolls each sixtieth of a second, right at the edge or past it */
export const MAX_STEP_PX = 24;

/**
 * How far to scroll each sixtieth of a second along one axis, for the pointer at `pointer`
 * in a view from `start` to `end`: back near the start, on near the end, faster the
 * nearer it is, and nothing in between.
 */
export function edgeStep(pointer: number, start: number, end: number): number {
  const zone = Math.min(EDGE_PX, (end - start) / 4);
  if (zone <= 0) return 0;
  const into = (depth: number) => Math.min(1, depth / zone) * MAX_STEP_PX;
  if (pointer < start + zone) return -Math.ceil(into(start + zone - pointer));
  if (pointer > end - zone) return Math.ceil(into(pointer - (end - zone)));
  return 0;
}

/**
 * How far to scroll for an animation frame `ms` after the last, so it scrolls as fast
 * however often the screen draws. A long pause counts as a short one, rather than jumping.
 */
export const forFrame = (step: number, ms: number) =>
  Math.round(step * (Math.min(ms, 100) / (1000 / 60)));
