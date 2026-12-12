import type { Picture } from "#lib/client/index.js";
import type { DisplayNode } from "#lib/layout.js";
import type { PictureParams } from "#lib/pictureEffect.js";
import type { Pixels } from "#lib/pictures.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { describe, expect, it, vi } from "vitest";

import { columnsOf, drawPicture, picturesIn, regionOf } from "#lib/pictureEffect.js";
import { flattestAxis, projectShape } from "#lib/projection.js";

vi.mock("#lib/client/index.js", () => ({ listPictures: vi.fn(), savePicture: vi.fn() }));

/** A grid of lights, `w` across and `h` up, turned `angle` about the vertical */
function grid(w: number, h: number, angle = 0, pitch = 0.01): DisplayNode[] {
  const nodes: DisplayNode[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const across = x * pitch;
      nodes.push({
        node: nodes.length,
        x: across * Math.cos(angle) - 3,
        y: y * pitch + 1,
        z: -across * Math.sin(angle) - 6,
      } as DisplayNode);
    }
  return nodes;
}

function picture(
  w: number,
  h: number,
  frames: number[][],
): { picture: Picture; frames: Pixels[] } {
  return {
    picture: {
      name: "p",
      width: w,
      height: h,
      durations_ms: frames.map(() => 100),
      frames_per_sheet: frames.length,
      columns: frames.length,
      original_name: "p.png",
      original_width: w,
      original_height: h,
    },
    frames: frames.map((data) => ({
      data: new Uint8ClampedArray(data) as Uint8ClampedArray<ArrayBuffer>,
      width: w,
      height: h,
    })),
  };
}

/** Each pixel a different colour: red is across, green is down */
function numbered(w: number, h: number, alpha = 255): number[] {
  const out: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.push(x, y, 7, alpha);
  return out;
}

const params = (p: Partial<PictureParams> = {}): PictureParams => ({
  picture: "p",
  fit: "fit",
  background: { r: 1, g: 2, b: 3 },
  offsetX: 0,
  offsetY: 0,
  ...p,
});

describe("straight on", () => {
  it("finds the surface lights are on", () => {
    const axis = flattestAxis(grid(5, 5, Math.PI / 6).map((n) => [n.x, n.y, n.z]));
    expect(Math.abs(axis[0])).toBeCloseTo(Math.sin(Math.PI / 6));
    expect(axis[1]).toBeCloseTo(0);
    expect(Math.abs(axis[2])).toBeCloseTo(Math.cos(Math.PI / 6));
  });

  it("sees a turned grid as a grid, left to right and up", () => {
    const nodes = grid(4, 3, Math.PI / 6);
    const { uv, aspect } = projectShape(null, nodes, true);
    expect(aspect).toBeCloseTo(3 / 2);
    expect(uv[0].u).toBeCloseTo(0);
    expect(uv[3].u).toBeCloseTo(1);
    expect(uv[0].v).toBeCloseTo(0);
    expect(uv[8].v).toBeCloseTo(1);
    expect(columnsOf(uv.map((p) => p.u))).toBe(4);
    expect(columnsOf(uv.map((p) => p.v))).toBe(3);
  });
});

describe("drawPicture", () => {
  const nodes = grid(8, 8);
  const shape = projectShape(null, nodes, true);

  it("shows a picture the size of the lights a pixel on each light, top at the top", () => {
    const lights = drawPicture(shape, picture(8, 8, [numbered(8, 8)]), 0, params());
    // The bottom-left light is the picture's bottom-left pixel
    expect(lights[0]).toEqual({ r: 0, g: 7, b: 7 });
    expect(lights[7]).toEqual({ r: 7, g: 7, b: 7 });
    expect(lights[63]).toEqual({ r: 7, g: 0, b: 7 });
  });

  it("averages a bigger picture down", () => {
    const big: number[] = [];
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) big.push(Math.floor(x / 4) * 10 + (x % 2), 0, 0, 255);
    const lights = drawPicture(shape, picture(32, 32, [big]), 0, params());
    expect(lights.slice(0, 8).map((l) => l.r)).toEqual([1, 11, 21, 31, 41, 51, 61, 71]);
  });

  it("fits a wide picture with the background above and below", () => {
    const lights = drawPicture(shape, picture(8, 4, [numbered(8, 4)]), 0, params());
    const column = [0, 1, 2, 3, 4, 5, 6, 7].map((row) => lights[row * 8]);
    expect(column[0]).toEqual({ r: 1, g: 2, b: 3 });
    expect(column[1]).toEqual({ r: 1, g: 2, b: 3 });
    expect(column[2]).toEqual({ r: 0, g: 3, b: 7 });
    expect(column[5]).toEqual({ r: 0, g: 0, b: 7 });
    expect(column[6]).toEqual({ r: 1, g: 2, b: 3 });
  });

  it("fills, stretches and moves", () => {
    const wide = picture(16, 8, [numbered(16, 8)]);
    // Fill cuts a quarter off each side
    expect(drawPicture(shape, wide, 0, params({ fit: "fill" }))[0]).toEqual({
      r: 4,
      g: 7,
      b: 7,
    });
    // Stretched, each light is two columns averaged: 2 and 3 make 2.5, rounded up
    expect(drawPicture(shape, wide, 0, params({ fit: "stretch" }))[1].r).toBe(3);
    // Moved right by half, the left half is the background
    const square = picture(8, 8, [numbered(8, 8)]);
    const moved = drawPicture(shape, square, 0, params({ offsetX: 0.5 }));
    expect(moved[3]).toEqual({ r: 1, g: 2, b: 3 });
    expect(moved[4]).toEqual({ r: 0, g: 7, b: 7 });
  });

  it("shows what's below clear pixels", () => {
    const clear = picture(8, 8, [numbered(8, 8, 0)]);
    expect(drawPicture(shape, clear, 0, params({ background: null }))[0].a).toBe(0);
    expect(drawPicture(shape, clear, 0, params())[0]).toEqual({ r: 1, g: 2, b: 3 });
  });

  it("shows the frame for the time, and the background before it's loaded", () => {
    const two = picture(8, 8, [
      numbered(8, 8),
      numbered(8, 8).map((v, i) => (i % 4 === 3 ? 255 : 200)),
    ]);
    expect(drawPicture(shape, two, 150, params())[0]).toEqual({ r: 200, g: 200, b: 200 });
    expect(drawPicture(shape, undefined, 0, params())[0]).toEqual({ r: 1, g: 2, b: 3 });
  });
});

it("works out where a picture goes", () => {
  expect(regionOf("fit", 1, 2)).toEqual({ left: 0, bottom: 0.25, width: 1, height: 0.5 });
  expect(regionOf("fill", 1, 2)).toEqual({ left: -0.5, bottom: 0, width: 2, height: 1 });
  expect(regionOf("stretch", 1, 2)).toEqual({ left: 0, bottom: 0, width: 1, height: 1 });
});

it("finds the pictures a project shows", () => {
  const clip = (effect: string, picture?: string) => ({
    effect: {
      kind: "effect",
      effect,
      dimension: "2d",
      params: { picture },
      projection_scene: null,
    },
  });
  const project = {
    layers: [
      { clips: [clip("picture", "a"), clip("picture", ""), clip("solid", "b")] },
      { clips: [clip("picture", "a"), clip("picture", "c"), clip("face", "d")] },
    ],
  } as unknown as SequenceProject;
  expect(picturesIn(project)).toEqual(["a", "c", "d"]);
});

describe("moving pictures", () => {
  const nodes = grid(8, 8);
  const shape = projectShape(null, nodes, true);
  // Three frames of 50 ms, each a different grey
  const greys = picture(
    8,
    8,
    [10, 20, 30].map((g) => numbered(8, 8).map((v, i) => (i % 4 === 3 ? 255 : g))),
  );
  greys.picture.durations_ms = [50, 50, 50];
  const at = (ms: number, p: Partial<PictureParams> = {}) =>
    drawPicture(shape, greys, ms, params(p))[0].r;

  it("shows each frame for its time, even when seconds don't add up exactly", () => {
    // 0.05 + 0.025 + ... isn't exactly 0.1 in floating point
    const ms = [0, 1, 2, 3, 4, 5].map((step) => ((step * 25) / 1000) * 1000);
    expect(ms.map((t) => at(t))).toEqual([10, 10, 20, 20, 30, 30]);
    expect(at(0.15 * 1000 - 1e-9)).toBe(10);
  });

  it("starts again, stays on the last frame, or shows the background at the end", () => {
    expect(at(160)).toBe(10);
    expect(at(160, { after: "hold" })).toBe(30);
    expect(at(160, { after: "clear" })).toBe(1);
    expect(at(149, { after: "clear" })).toBe(30);
  });

  it("scrolls, and repeats side by side", () => {
    const columns = picture(8, 8, [numbered(8, 8)]);
    const row = (ms: number, p: Partial<PictureParams>) =>
      drawPicture(shape, columns, ms, params(p))
        .slice(0, 8)
        .map((l) => l.r);
    // A quarter of a width a second: after a second, two lights further right
    expect(row(1000, { scroll: 0.25 })).toEqual([1, 1, 0, 1, 2, 3, 4, 5]);
    expect(row(1000, { scroll: 0.25, repeat: true })).toEqual([6, 7, 0, 1, 2, 3, 4, 5]);
    // Going left
    expect(row(1000, { scroll: 0.25, angle: 180, repeat: true })).toEqual([
      2, 3, 4, 5, 6, 7, 0, 1,
    ]);
    // Going up two lights, the bottom row comes round from the top: the picture's second row
    const up = drawPicture(
      shape,
      columns,
      1000,
      params({ scroll: 0.25, angle: 90, repeat: true }),
    );
    expect(up[0].g).toBe(1);
  });
});
