/**
 * Faces for lip sync: a picture with a frame for each mouth shape, found from the frames'
 * names. xLights' faces are named like `Santa05_ai_eo`: the shape, then eyes open (`eo`)
 * or closed (`ec`). See docs/internals/LipSync.md.
 */
import type { Picture } from "#lib/client/index.js";
import type { MouthShape } from "#lib/lipSync.js";

export const MOUTH_SHAPES: MouthShape[] = [
  "AI",
  "E",
  "O",
  "U",
  "WQ",
  "MBP",
  "FV",
  "L",
  "etc",
  "rest",
];

export type Eyes = "open" | "closed";

const SHAPE_NAMES = new Map(MOUTH_SHAPES.map((s) => [s.toLowerCase(), s]));
const EYE_NAMES: Record<string, Eyes> = {
  eo: "open",
  open: "open",
  ec: "closed",
  closed: "closed",
  shut: "closed",
};

/** The shape and eyes a frame's name says it is, if it says */
export function frameShape(name: string): { shape: MouthShape; eyes: Eyes } | undefined {
  const words = name.toLowerCase().split(/[^a-z0-9]+/);
  // The last word that's a shape, so a name like "rest_e_eo" isn't taken as rest
  const shape = words.findLast((w) => SHAPE_NAMES.has(w));
  if (!shape) return undefined;
  const eyes = words.map((w) => EYE_NAMES[w]).find((e) => e !== undefined) ?? "open";
  return { shape: SHAPE_NAMES.get(shape) as MouthShape, eyes };
}

/** A face: which frame shows each shape, with eyes open and closed */
export interface Face {
  open: Partial<Record<MouthShape, number>>;
  closed: Partial<Record<MouthShape, number>>;
  /** The shapes it has no frame for, with either eyes */
  missing: MouthShape[];
}

/** The face a picture is, if any of its frames are named for mouth shapes */
export function faceOf(picture: Picture): Face | undefined {
  const names = picture.frame_names ?? [];
  const face: Face = { open: {}, closed: {}, missing: [] };
  let found = false;
  names.forEach((name, frame) => {
    const at = frameShape(name);
    if (!at) return;
    found = true;
    face[at.eyes][at.shape] ??= frame;
  });
  if (!found) return undefined;
  face.missing = MOUTH_SHAPES.filter(
    (s) => face.open[s] === undefined && face.closed[s] === undefined,
  );
  return face;
}

/** What several images' names have in common, as a name for the picture made from them:
 * "Santa05_ai_eo.png" and "Santa05_e_eo.png" make "Santa05" */
export function commonName(files: string[]): string {
  const stems = files.map((f) => (f.split(/[/\\]/).pop() ?? "").replace(/\.[^.]*$/, ""));
  if (stems.length === 0) return "";
  let common = stems[0];
  for (const stem of stems.slice(1)) {
    let n = 0;
    while (n < common.length && n < stem.length && common[n] === stem[n]) n++;
    common = common.slice(0, n);
  }
  return common.replace(/[^\p{L}\p{N}]+$/u, "");
}
