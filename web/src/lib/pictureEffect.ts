/**
 * Showing pictures on the lights. See `docs/internals/Pictures.md`.
 *
 * A picture's frames are fetched before a project is drawn, by `loadProjectPictures`, and
 * kept here, so drawing never waits. A picture that isn't loaded shows the background.
 */
import type { Color, Picture } from "#lib/client/index.js";
import type { Light } from "#lib/lightEffects.js";
import type { Pixels } from "#lib/pictures.js";
import type { Projected } from "#lib/projection.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { writable } from "svelte/store";

import { listPictures } from "#lib/client/index.js";
import { fade } from "#lib/lightEffects.js";
import { boxResize, frameAtTime, loadFrames } from "#lib/pictures.js";

interface Loaded {
  picture: Picture;
  frames: Pixels[];
}

const loaded = new Map<string, Loaded>();
const loading = new Map<string, Promise<void>>();
/** Changes whenever a picture arrives, so previews can draw it */
export const picturesLoaded = writable(0);

/** A picture and its frames, if they've been fetched */
export function loadedPicture(name: string): Loaded | undefined {
  return loaded.get(name);
}

/** Keep a picture that's already been fetched */
function storePicture(picture: Picture, frames: Pixels[]) {
  loaded.set(picture.name, { picture, frames });
  picturesLoaded.update((n) => n + 1);
}

/** Forget a picture, so it's fetched again. For when it's replaced or deleted. */
export function forgetPicture(name: string) {
  loaded.delete(name);
  picturesLoaded.update((n) => n + 1);
}

/** The effects that show a picture, chosen by its name in `params.picture` */
const SHOW_PICTURES = new Set(["picture", "face"]);

/** The names of the pictures a project shows, in pictures and faces */
export function picturesIn(project: SequenceProject): string[] {
  const names = new Set<string>();
  for (const clip of project.layers.flatMap((l) => l.clips)) {
    if (clip.effect.kind !== "effect" || !SHOW_PICTURES.has(clip.effect.effect)) continue;
    const picture = clip.effect.params.picture;
    if (typeof picture === "string" && picture) names.add(picture);
  }
  return [...names];
}

/** Fetch every picture a project shows. One that's changed on the server is fetched
 * again. */
export async function loadProjectPictures(project: SequenceProject): Promise<void> {
  await loadPictures(picturesIn(project));
}

/** Fetch some pictures by name, unless they're already here and the same */
export async function loadPictures(wanted: string[]): Promise<void> {
  if (wanted.length === 0) return;
  const { data: pictures = [] } = await listPictures();
  await Promise.all(
    wanted.map((name) => {
      const picture = pictures.find((p) => p.name === name);
      if (!picture) return;
      const have = loaded.get(name);
      if (have && JSON.stringify(have.picture) === JSON.stringify(picture)) return;
      let request = loading.get(name);
      if (!request) {
        request = loadFrames(picture)
          .then((frames) => storePicture(picture, frames))
          .catch((e: unknown) => console.warn(e))
          .finally(() => loading.delete(name));
        loading.set(name, request);
      }
      return request;
    }),
  );
}

export type Fit = "fit" | "fill" | "stretch";

export interface PictureParams {
  /** A picture's name, or empty while none is chosen */
  picture: string;
  fit: Fit;
  background: Color | null;
  /** How far the picture is moved right, and up, in widths and heights of the lights */
  offsetX: number;
  offsetY: number;
  /** What happens after the last frame. Unset is `loop`, as projects from before it. */
  after?: After;
  /** The way it scrolls, in degrees: 0 is right and 90 is up */
  angle?: number;
  /** How fast it scrolls, in widths or heights of the lights a second. Unset is still. */
  scroll?: number;
  /** Repeats side by side and above and below, so scrolling never runs out */
  repeat?: boolean;
}

/** Start again, stay on the last frame, or show the background */
type After = "loop" | "hold" | "clear";

/** The frame showing `ms` into a picture, or `undefined` if it's finished and gone */
function frameFor(picture: Picture, ms: number, after: After = "loop") {
  const total = picture.durations_ms.reduce((a, b) => a + b, 0);
  // A frame's time is worked out in seconds, so allow for rounding
  const at = ms + 1e-3;
  if (after === "clear" && at >= total) return undefined;
  return frameAtTime(picture, at, after === "loop");
}

/** How many columns of lights there are along an axis, counting lights in a line
 * together. Lights spread all over count as a column each. */
export function columnsOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  let columns = sorted.length > 0 ? 1 : 0;
  for (let i = 1; i < sorted.length; i++) if (sorted[i] - sorted[i - 1] > 1e-3) columns++;
  return columns;
}

/**
 * Where each light is in the cells the lights make, from 0 to 1, with half a cell beyond
 * the outermost lights, so each light is the middle of its own cell. With it, the shape of
 * the cells, as their width for their height.
 */
function cellsOf({ uv, aspect }: Projected) {
  const across = columnsOf(uv.map((p) => p.u));
  const up = columnsOf(uv.map((p) => p.v));
  const cell = (x: number, n: number) => (n <= 1 ? 0.5 : (x * (n - 1) + 0.5) / n);
  // Lights in a single line are a cell wide
  const widen = (n: number) => (n <= 1 ? 0 : n / (n - 1));
  const width = across <= 1 ? (up <= 1 ? 1 : 1 / up) : up <= 1 ? across : aspect;
  const shape = across > 1 && up > 1 ? (width * widen(across)) / widen(up) : width;
  return {
    cells: uv.map(({ u, v }) => ({ u: cell(u, across), v: cell(v, up) })),
    across,
    up,
    shape,
  };
}

/** Where the picture goes in the lights' cells: its left, bottom, width and height */
export function regionOf(fit: Fit, lights: number, picture: number) {
  let width = 1;
  let height = 1;
  if (fit === "fit") {
    if (picture > lights) height = lights / picture;
    else width = picture / lights;
  } else if (fit === "fill") {
    if (picture > lights) width = picture / lights;
    else height = lights / picture;
  }
  return { left: (1 - width) / 2, bottom: (1 - height) / 2, width, height };
}

/** Frames made smaller, kept for each size they're drawn at */
const resized = new WeakMap<Pixels, Map<string, Pixels>>();
function resize(frame: Pixels, width: number, height: number): Pixels {
  if (width >= frame.width && height >= frame.height) return frame;
  width = Math.min(width, frame.width);
  height = Math.min(height, frame.height);
  const sizes = resized.get(frame) ?? new Map<string, Pixels>();
  resized.set(frame, sizes);
  const key = `${width}x${height}`;
  let found = sizes.get(key);
  if (!found) {
    found = boxResize(frame, width, height);
    sizes.set(key, found);
  }
  return found;
}

const CLEAR: Light = { r: 0, g: 0, b: 0, a: 0 };

/**
 * A picture across the lights, `ms` into it. Each light shows the average of the part of
 * the picture it covers.
 */
export function drawPicture(
  projected: Projected,
  picture: Loaded | undefined,
  ms: number,
  p: PictureParams,
): Light[] {
  const background = p.background ?? CLEAR;
  if (!picture || picture.frames.length === 0) return projected.uv.map(() => background);
  const index = frameFor(picture.picture, ms, p.after);
  if (index === undefined) return projected.uv.map(() => background);
  return drawFrame(projected, picture.frames[index], ms, p);
}

/** One frame of a picture across the lights, placed, scrolled `ms` in, and repeated as
 * `p` says */
export function drawFrame(
  projected: Projected,
  frame: Pixels,
  ms: number,
  p: Pick<
    PictureParams,
    "fit" | "background" | "offsetX" | "offsetY" | "angle" | "scroll" | "repeat"
  >,
): Light[] {
  const background = p.background ?? CLEAR;
  const { cells, across, up, shape } = cellsOf(projected);
  const region = regionOf(p.fit, shape, frame.width / frame.height);
  const angle = ((p.angle ?? 0) * Math.PI) / 180;
  const travelled = ((p.scroll ?? 0) * ms) / 1000;
  region.left += (p.offsetX || 0) + Math.cos(angle) * travelled;
  region.bottom += (p.offsetY || 0) + Math.sin(angle) * travelled;
  // As many pixels as there are lights over the picture, and no more than it has
  const pixels = resize(
    frame,
    Math.max(1, Math.round(region.width * across)),
    Math.max(1, Math.round(region.height * up)),
  );
  return cells.map(({ u, v }) => {
    let x = (u - region.left) / region.width;
    // The picture's top row is at the top
    let y = 1 - (v - region.bottom) / region.height;
    if (p.repeat) {
      x -= Math.floor(x);
      y -= Math.floor(y);
    }
    if (!(x >= 0 && x < 1 && y >= 0 && y < 1)) return background;
    const px = Math.min(pixels.width - 1, Math.floor(x * pixels.width));
    const py = Math.min(pixels.height - 1, Math.floor(y * pixels.height));
    const i = (py * pixels.width + px) * 4;
    const color = { r: pixels.data[i], g: pixels.data[i + 1], b: pixels.data[i + 2] };
    return fade(background, color, pixels.data[i + 3] / 255);
  });
}
