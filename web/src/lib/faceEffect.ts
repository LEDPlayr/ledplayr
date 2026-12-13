/**
 * The Face effect: a face whose mouth follows a lyrics track by itself, and blinks now and
 * then. See docs/internals/LipSync.md.
 */
import type { Color } from "#lib/client/index.js";
import type { Eyes, Face } from "#lib/faces.js";
import type { Light } from "#lib/lightEffects.js";
import type { LyricsTrack, MouthShape } from "#lib/lipSync.js";
import type { Fit } from "#lib/pictureEffect.js";
import type { Projected } from "#lib/projection.js";

import { faceOf } from "#lib/faces.js";
import { drawFrame, loadedPicture } from "#lib/pictureEffect.js";
import { hashString } from "#lib/rng.js";

export interface FaceParams {
  /** A picture with frames named for mouth shapes, or empty while none is chosen */
  picture: string;
  /** The lyrics track the mouth follows. Empty follows the project's first. */
  lyrics: string;
  eyes: Eyes | "blink";
  fit: Fit;
  background: Color | null;
  offsetX: number;
  offsetY: number;
}

/** The track a face follows: the one chosen, or the first if that's gone or none was */
export function trackFor(tracks: LyricsTrack[], id: string): LyricsTrack | undefined {
  return tracks.find((t) => t.id === id) ?? tracks[0];
}

/** The mouth shape at a frame: rest when nothing is being sung */
export function shapeAt(track: LyricsTrack | undefined, frame: number): MouthShape {
  const within = (t: { start_frame: number; length_frames: number }) =>
    frame >= t.start_frame && frame < t.start_frame + t.length_frames;
  const phrase = track?.phrases.find(within);
  const word = phrase?.words.find(within);
  return word?.shapes.find(within)?.shape ?? "rest";
}

/** How often eyes blink, and for how long */
const BLINK_EVERY_MS = 4000;
const BLINK_FOR_MS = 150;

/**
 * Whether the eyes are open `ms` into a clip. Blinking closes them for a moment once
 * every few seconds, at a time worked out from the clip and which blink it is, so every
 * bake is the same and faces in different clips don't blink together.
 */
export function eyesAt(mode: FaceParams["eyes"], seed: number, ms: number): Eyes {
  if (mode !== "blink") return mode;
  const n = Math.floor(ms / BLINK_EVERY_MS);
  // Somewhere in the middle of each few seconds, never across into the next
  const at =
    n * BLINK_EVERY_MS +
    500 +
    ((hashString(`${seed}:${n}`) % 1000) / 1000) * (BLINK_EVERY_MS - 500 - BLINK_FOR_MS);
  return ms >= at && ms < at + BLINK_FOR_MS ? "closed" : "open";
}

/** The shapes to show instead, nearest first, when a face doesn't have one */
const INSTEAD: Record<MouthShape, MouthShape[]> = {
  AI: ["E", "O", "etc"],
  E: ["AI", "etc"],
  O: ["U", "AI"],
  U: ["O", "WQ"],
  WQ: ["U", "O"],
  MBP: ["rest"],
  FV: ["etc", "MBP"],
  L: ["etc", "E"],
  etc: ["rest", "E"],
  rest: ["MBP", "etc"],
};

/**
 * The frame showing a shape with some eyes. A face missing the shape uses the nearest it
 * has, and one without those eyes uses the other. Failing all that, its first frame.
 */
export function faceFrame(face: Face | undefined, shape: MouthShape, eyes: Eyes): number {
  if (!face) return 0;
  const other: Eyes = eyes === "open" ? "closed" : "open";
  for (const s of [shape, ...INSTEAD[shape], "rest" as const]) {
    const frame = face[eyes][s] ?? face[other][s];
    if (frame !== undefined) return frame;
  }
  const any = [...Object.values(face[eyes]), ...Object.values(face[other])];
  return any.length > 0 ? Math.min(...any) : 0;
}

/** The faces worked out from pictures, kept while the picture is the same */
const faces = new WeakMap<object, Face | undefined>();

/**
 * A face across the lights at `frame`, `ms` into its clip: the mouth from the lyrics track,
 * and the eyes open, closed or blinking. A face that isn't loaded shows the background.
 */
export function drawFace(
  projected: Projected,
  p: FaceParams,
  tracks: LyricsTrack[],
  frame: number,
  ms: number,
  seed: number,
): Light[] {
  const loaded = loadedPicture(p.picture);
  if (!loaded || loaded.frames.length === 0) {
    const background = p.background ?? { r: 0, g: 0, b: 0, a: 0 };
    return projected.uv.map(() => background);
  }
  if (!faces.has(loaded.picture)) faces.set(loaded.picture, faceOf(loaded.picture));
  const index = faceFrame(
    faces.get(loaded.picture),
    shapeAt(trackFor(tracks, p.lyrics), frame),
    eyesAt(p.eyes, seed, ms),
  );
  return drawFrame(projected, loaded.frames[index] ?? loaded.frames[0], ms, p);
}
