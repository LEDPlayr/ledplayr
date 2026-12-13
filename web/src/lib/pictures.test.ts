import type { Picture } from "#lib/client/index.js";

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";

import {
  boxResize,
  frameAt,
  frameAtTime,
  frameSize,
  pictureName,
  sheetLayout,
  unzipImages,
  zipImages,
} from "#lib/pictures.js";

vi.mock("#lib/client/index.js", () => ({}));
vi.mock("#lib/stores.js", () => ({}));

const pixels = (width: number, height: number, at: (x: number, y: number) => number[]) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(at(x, y), (y * width + x) * 4);
  return { data, width, height };
};

test("frames are kept small enough, and never enlarged", () => {
  expect(frameSize(32, 32, 1)).toEqual({ width: 32, height: 32 });
  expect(frameSize(1920, 1080, 1)).toEqual({ width: 256, height: 144 });
  expect(frameSize(1920, 1080, 1, 512)).toEqual({ width: 512, height: 288 });
  expect(frameSize(4000, 4000, 1, 5000)).toEqual({ width: 1024, height: 1024 });
  // A three-minute video at 25 frames a second
  const long = frameSize(1920, 1080, 4500);
  expect(long.width).toBeLessThan(256);
  expect(long.width * long.height * 4500).toBeLessThanOrEqual(1000 * 256 * 256);
  expect(long.width).toBeGreaterThan(100);
});

test("frames are laid out in images no bigger than 4096 pixels", () => {
  expect(sheetLayout(1, 32, 32)).toEqual({ framesPerSheet: 1, columns: 1 });
  expect(sheetLayout(185, 32, 32)).toEqual({ framesPerSheet: 185, columns: 128 });
  const big = sheetLayout(4500, 256, 144);
  expect(big.columns * 256).toBeLessThanOrEqual(4096);
  expect(Math.ceil(big.framesPerSheet / big.columns) * 144).toBeLessThanOrEqual(4096);

  const picture = { width: 32, height: 32, frames_per_sheet: 6, columns: 4 } as Picture;
  expect(frameAt(picture, 5)).toEqual({ sheet: 0, x: 32, y: 32 });
  expect(frameAt(picture, 7)).toEqual({ sheet: 1, x: 32, y: 0 });
});

test("the same size keeps every pixel", () => {
  const source = pixels(4, 3, (x, y) => [x * 60, y * 80, (x * y) % 256, 255]);
  expect(boxResize(source, 4, 3)).toEqual(source);
});

test("smaller averages the pixels each covers, ignoring clear ones", () => {
  // Black and white stripes a pixel wide become grey, not black or white
  const stripes = pixels(4, 2, (x) => (x % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  const half = boxResize(stripes, 2, 1);
  expect([...half.data]).toEqual([128, 128, 128, 255, 128, 128, 128, 255]);
  // Red next to clear stays red, half covering
  const edge = pixels(2, 1, (x) => (x ? [0, 0, 0, 0] : [255, 0, 0, 255]));
  expect([...boxResize(edge, 1, 1).data]).toEqual([255, 0, 0, 128]);
  // A third of a pixel each way
  const thirds = boxResize(
    pixels(3, 1, (x) => [x * 90, 0, 0, 255]),
    2,
    1,
  );
  expect([...thirds.data]).toEqual([30, 0, 0, 255, 150, 0, 0, 255]);
});

test("pictures are named after their files", () => {
  expect(pictureName("Santa face.png")).toBe("Santa face");
  expect(pictureName("../../etc/passwd")).toBe("passwd");
  expect(pictureName(".hidden.gif")).toBe("hidden");
  expect(pictureName("....gif")).toBe("picture");
  expect(pictureName("bluey-intro.v2.webm")).toBe("bluey-intro_v2");
});

test("frames show for their own times, and go round", () => {
  const picture = { durations_ms: [100, 50, 200] } as Picture;
  expect([0, 99, 100, 149, 150, 349, 350].map((t) => frameAtTime(picture, t))).toEqual([
    0, 0, 1, 1, 2, 2, 0,
  ]);
  expect(frameAtTime(picture, 1000, false)).toBe(2);
});

test("images are zipped and unzipped in order, with names used twice numbered", () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  const images = [
    { name: "b_mbp.png", data: bytes("one") },
    { name: "a_ai.png", data: bytes("two") },
    { name: "b_mbp.png", data: bytes("three") },
  ];
  expect(unzipImages(zipImages(images))).toEqual([
    images[0],
    images[1],
    { name: "b_mbp (2).png", data: bytes("three") },
  ]);
});

test("zipped images can be opened by other tools", () => {
  const dir = mkdtempSync(join(tmpdir(), "zip-"));
  try {
    const zip = zipImages([{ name: "a.png", data: new TextEncoder().encode("hello") }]);
    writeFileSync(join(dir, "test.zip"), zip);
    execFileSync("python3", ["-I", "-m", "zipfile", "-e", join(dir, "test.zip"), dir]);
    expect(readFileSync(join(dir, "a.png"), "utf8")).toBe("hello");
  } finally {
    rmSync(dir, { recursive: true });
  }
});
