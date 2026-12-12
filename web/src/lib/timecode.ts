/** Frames as times, and the marks along the timeline's ruler */

/** A frame's time as minutes, seconds and hundredths, like `1:03.25` */
export function formatTime(frame: number, stepTimeMs: number): string {
  const hundredths = Math.round((frame * stepTimeMs) / 10);
  const minutes = Math.floor(hundredths / 6000);
  const seconds = (hundredths % 6000) / 100;
  return `${minutes}:${seconds.toFixed(2).padStart(5, "0")}`;
}

/** A time on the ruler, shorter when it's a whole second */
function shortTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  const whole = Math.abs(rest - Math.round(rest)) < 1e-9;
  const shown = whole
    ? String(Math.round(rest)).padStart(2, "0")
    : rest.toFixed(2).padStart(5, "0");
  return `${minutes}:${shown}`;
}

export type RulerUnits = "frames" | "seconds";

/** Labels closer together than this would run into each other */
const MIN_SPACING_PX = 56;
const FRAME_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
const SECOND_STEPS = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

/** Where the ruler's marks go, as frames from the start, spaced to fit the zoom */
export function rulerMarks(
  totalFrames: number,
  pxPerFrame: number,
  stepTimeMs: number,
  units: RulerUnits,
): { frame: number; label: string }[] {
  if (units === "frames") {
    const step =
      FRAME_STEPS.find((s) => s * pxPerFrame >= MIN_SPACING_PX) ?? FRAME_STEPS.at(-1)!;
    return Array.from({ length: Math.floor(totalFrames / step) + 1 }, (_, i) => ({
      frame: i * step,
      label: String(i * step),
    }));
  }
  const framesPerSecond = 1000 / stepTimeMs;
  const step =
    SECOND_STEPS.find((s) => s * framesPerSecond * pxPerFrame >= MIN_SPACING_PX) ??
    SECOND_STEPS.at(-1)!;
  const seconds = (totalFrames * stepTimeMs) / 1000;
  return Array.from({ length: Math.floor(seconds / step + 1e-9) + 1 }, (_, i) => ({
    frame: i * step * framesPerSecond,
    label: shortTime(i * step),
  }));
}

/** Snapping finer than this would be too fiddly to aim at */
const MIN_SNAP_PX = 14;

/** The nearest frame to snap to: round numbers of frames, or round fractions of a second,
 * finer the further it's zoomed in */
export function snapTo(
  frame: number,
  pxPerFrame: number,
  stepTimeMs: number,
  units: RulerUnits,
): number {
  if (units === "frames") {
    const step = FRAME_STEPS.find((s) => s * pxPerFrame >= MIN_SNAP_PX) ?? FRAME_STEPS.at(-1)!;
    return Math.round(frame / step) * step;
  }
  const framesPerSecond = 1000 / stepTimeMs;
  const step =
    SECOND_STEPS.find((s) => s * framesPerSecond * pxPerFrame >= MIN_SNAP_PX) ??
    SECOND_STEPS.at(-1)!;
  const seconds = Math.round(frame / framesPerSecond / step) * step;
  return Math.round(seconds * framesPerSecond);
}
