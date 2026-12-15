/**
 * Pictures, GIFs and videos, converted once when they're uploaded into frames the size the
 * lights need. See `docs/internals/Pictures.md`.
 *
 * Converting uses the browser's own decoders. Everything after that, including baking,
 * only reads the frames, so it's quick and the same in every browser.
 */
import type { Picture } from "#lib/client/index.js";

import { unzipSync, zipSync } from "fflate";

import { message } from "#lib/api.js";
import { savePicture } from "#lib/client/index.js";

/** The longest side of a frame, unless it's asked for bigger */
export const DEFAULT_SIZE = 256;
/** Bigger than anything the lights need. The server refuses bigger frames. */
export const MAX_SIZE = 1024;
/** Videos are taken at this many frames a second, at most */
const VIDEO_RATE = 25;
/** The pixels of every frame together, so baking a long video doesn't run out of memory:
 * 1,000 frames of 256 × 256 */
const PIXEL_BUDGET = 1000 * 256 * 256;
/** The longest side of an image of frames, which every browser can make */
const SHEET_SIZE = 4096;

/** How big each frame is kept: inside `size` × `size`, never enlarged, and smaller still
 * if there are so many frames they'd use too much memory */
export function frameSize(width: number, height: number, frames: number, size = DEFAULT_SIZE) {
  let scale = Math.min(1, Math.min(size, MAX_SIZE) / Math.max(width, height));
  const budget = Math.sqrt(PIXEL_BUDGET / Math.max(1, frames) / (width * height));
  scale = Math.min(scale, budget);
  return {
    width: Math.max(1, Math.floor(width * scale + 1e-9)),
    height: Math.max(1, Math.floor(height * scale + 1e-9)),
  };
}

/** How frames are laid out in images: `columns` across, `framesPerSheet` in each */
export function sheetLayout(frames: number, width: number, height: number) {
  const across = Math.max(1, Math.floor(SHEET_SIZE / width));
  const down = Math.max(1, Math.floor(SHEET_SIZE / height));
  const framesPerSheet = Math.min(frames, across * down);
  const columns = Math.min(across, framesPerSheet);
  return { framesPerSheet, columns };
}

/** Where a frame is: which image, and where in it */
export function frameAt(picture: Picture, frame: number) {
  const sheet = Math.floor(frame / picture.frames_per_sheet);
  const index = frame % picture.frames_per_sheet;
  return {
    sheet,
    x: (index % picture.columns) * picture.width,
    y: Math.floor(index / picture.columns) * picture.height,
  };
}

/** A name for a picture from its file's name: without the extension, and only letters,
 * numbers, spaces, dashes and underscores */
export function pictureName(file: string): string {
  const stem = (file.split(/[/\\]/).pop() ?? "").replace(/\.[^.]*$/, "");
  const name = stem
    .replace(/[^\p{L}\p{N} _-]+/gu, "_")
    .replace(/^[_ .]+/, "")
    .trim();
  return name || "picture";
}

/** The extension the original is kept with */
function originalExtension(file: File): string {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(file.name)?.[1];
  if (ext) return ext.toLowerCase();
  return (
    file.type
      .split("/")[1]
      ?.replace(/[^a-z0-9]/gi, "")
      .slice(0, 8) || "bin"
  );
}

/** Pixels, as in `ImageData`: red, green, blue and alpha, a row at a time */
export interface Pixels {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

/**
 * Scales `source` to `width` × `height`, each pixel the average of the pixels it covers,
 * so a big picture made small looks right rather than speckled. The same size gives back
 * exactly the same pixels. Clear pixels don't count toward the colour.
 */
export function boxResize(source: Pixels, width: number, height: number): Pixels {
  const out = new Uint8ClampedArray(width * height * 4);
  const sx = source.width / width;
  const sy = source.height / height;
  const { data } = source;
  for (let y = 0; y < height; y++) {
    const y0 = y * sy;
    const y1 = y0 + sy;
    for (let x = 0; x < width; x++) {
      const x0 = x * sx;
      const x1 = x0 + sx;
      let r = 0,
        g = 0,
        b = 0,
        a = 0,
        area = 0;
      for (let py = Math.floor(y0); py < Math.ceil(y1); py++) {
        const wy = Math.min(py + 1, y1) - Math.max(py, y0);
        for (let px = Math.floor(x0); px < Math.ceil(x1); px++) {
          const w = wy * (Math.min(px + 1, x1) - Math.max(px, x0));
          const i = (py * source.width + px) * 4;
          const alpha = data[i + 3] * w;
          r += data[i] * alpha;
          g += data[i + 1] * alpha;
          b += data[i + 2] * alpha;
          a += alpha;
          area += w;
        }
      }
      const o = (y * width + x) * 4;
      if (a > 0) {
        out[o] = Math.round(r / a);
        out[o + 1] = Math.round(g / a);
        out[o + 2] = Math.round(b / a);
      }
      out[o + 3] = Math.round(a / area);
    }
  }
  return { data: out, width, height };
}

interface DecodedFrame {
  image: CanvasImageSource;
  /** Milliseconds it shows for */
  duration: number;
}

interface Decoded {
  width: number;
  height: number;
  /** How many frames there will be, before they're all decoded */
  count: number;
  frames: AsyncGenerator<DecodedFrame>;
}

const ANIMATED = ["image/gif", "image/webp", "image/png", "image/apng", "image/avif"];

async function decode(file: File): Promise<Decoded> {
  if (file.type.startsWith("video/")) return decodeVideo(file);
  if (ANIMATED.includes(file.type) && "ImageDecoder" in globalThis) {
    if (await ImageDecoder.isTypeSupported(file.type)) return decodeAnimated(file);
  }
  const image = await createImageBitmap(file, {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  return {
    width: image.width,
    height: image.height,
    count: 1,
    frames: (async function* () {
      yield { image, duration: 1000 };
    })(),
  };
}

/** GIFs, animated WebP and APNG, a frame at a time */
async function decodeAnimated(file: File): Promise<Decoded> {
  const decoder = new ImageDecoder({
    data: file.stream(),
    type: file.type,
    colorSpaceConversion: "none",
  });
  await decoder.tracks.ready;
  await decoder.completed;
  const track = decoder.tracks.selectedTrack;
  const count = Math.max(1, track?.frameCount ?? 1);
  const first = await decoder.decode({ frameIndex: 0 });
  const { displayWidth: width, displayHeight: height } = first.image;
  first.image.close();
  return {
    width,
    height,
    count,
    frames: (async function* () {
      try {
        for (let frameIndex = 0; frameIndex < count; frameIndex++) {
          const { image } = await decoder.decode({ frameIndex });
          // Microseconds. Browsers show GIF frames of 0 or 10 ms for 100 ms.
          const ms = (image.duration ?? 0) / 1000;
          yield { image, duration: ms > 10 ? ms : 100 };
        }
      } finally {
        decoder.close();
      }
    })(),
  };
}

function once(target: EventTarget, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    target.addEventListener(event, () => resolve(), { once: true });
    target.addEventListener("error", () => reject(new Error(`Couldn't read the video`)), {
      once: true,
    });
  });
}

/** A video, taken at `VIDEO_RATE` frames a second */
async function decodeVideo(file: File): Promise<Decoded> {
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  const url = URL.createObjectURL(file);
  video.src = url;
  await once(video, "loadedmetadata");
  // Some recordings don't say how long they are until the end has been found
  if (!Number.isFinite(video.duration)) {
    video.currentTime = Number.MAX_SAFE_INTEGER;
    await once(video, "seeked");
  }
  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) {
    URL.revokeObjectURL(url);
    throw new Error("Couldn't tell how long the video is");
  }
  const step = 1 / VIDEO_RATE;
  const count = Math.max(1, Math.floor(duration * VIDEO_RATE + 1e-6));
  return {
    width: video.videoWidth,
    height: video.videoHeight,
    count,
    frames: (async function* () {
      try {
        for (let i = 0; i < count; i++) {
          // The middle of each frame, so rounding never lands on the one before
          video.currentTime = Math.min(duration, (i + 0.5) * step);
          await once(video, "seeked");
          yield { image: video, duration: 1000 / VIDEO_RATE };
        }
      } finally {
        URL.revokeObjectURL(url);
        video.removeAttribute("src");
      }
    })(),
  };
}

/** A frame's pixels, at its own size */
/**
 * Several images as the frames of one picture, in order, each showing for a second.
 * Each is a still: a GIF gives its first frame. They're all made the first one's size.
 */
async function decodeSeveral(files: File[]): Promise<Decoded> {
  const read = async (file: File) => {
    if (file.type.startsWith("video/")) {
      throw new Error(`${file.name} is a video: only pictures can be put together`);
    }
    try {
      return await createImageBitmap(file, {
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      });
    } catch {
      throw new Error(`Couldn't read ${file.name}`);
    }
  };
  const first = await read(files[0]);
  return {
    width: first.width,
    height: first.height,
    count: files.length,
    frames: (async function* () {
      for (let i = 0; i < files.length; i++) {
        yield { image: i === 0 ? first : await read(files[i]), duration: 1000 };
      }
    })(),
  };
}

/** A file's name without its folder or extension */
const stemOf = (file: string) => (file.split(/[/\\]/).pop() ?? "").replace(/\.[^.]*$/, "");

function pixelsOf(image: CanvasImageSource, width: number, height: number): ImageData {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Couldn't draw a frame");
  context.drawImage(image, 0, 0, width, height);
  return context.getImageData(0, 0, width, height);
}

interface Converted {
  picture: Omit<Picture, "name">;
  sheets: Blob[];
}

/**
 * Converts a picture, GIF or video into frames, no bigger than `size` × `size`. Several
 * images make one picture, a frame each, named after the images. `progress` is told how
 * many frames are done, of how many.
 */
async function convert(
  source: File | File[],
  size = DEFAULT_SIZE,
  progress?: (done: number, of: number) => void,
): Promise<Converted> {
  const decoded = Array.isArray(source) ? await decodeSeveral(source) : await decode(source);
  const { width, height } = frameSize(decoded.width, decoded.height, decoded.count, size);
  const layout = sheetLayout(decoded.count, width, height);
  // A huge picture is first drawn by the browser at a few times the size it's kept, so
  // averaging its pixels doesn't take long
  const scale = Math.min(
    1,
    (4 * Math.max(width, height)) / Math.max(decoded.width, decoded.height),
  );
  const readWidth = Math.max(width, Math.round(decoded.width * scale));
  const readHeight = Math.max(height, Math.round(decoded.height * scale));

  const sheets: Blob[] = [];
  const durations: number[] = [];
  let sheet: OffscreenCanvasRenderingContext2D | null = null;
  const finish = async () => {
    if (sheet) sheets.push(await sheet.canvas.convertToBlob({ type: "image/png" }));
    sheet = null;
  };
  for await (const { image, duration } of decoded.frames) {
    const index = durations.length % layout.framesPerSheet;
    if (index === 0) {
      await finish();
      const frames = Math.min(layout.framesPerSheet, decoded.count - durations.length);
      const rows = Math.ceil(frames / layout.columns);
      const canvas = new OffscreenCanvas(
        Math.min(frames, layout.columns) * width,
        rows * height,
      );
      sheet = canvas.getContext("2d");
      if (!sheet) throw new Error("Couldn't keep the frames");
    }
    const pixels = boxResize(pixelsOf(image, readWidth, readHeight), width, height);
    if ("close" in image && typeof image.close === "function") image.close();
    sheet?.putImageData(
      new ImageData(pixels.data, width, height),
      (index % layout.columns) * width,
      Math.floor(index / layout.columns) * height,
    );
    durations.push(Math.round(duration));
    progress?.(durations.length, decoded.count);
  }
  await finish();

  return {
    picture: {
      width,
      height,
      durations_ms: durations,
      frames_per_sheet: layout.framesPerSheet,
      columns: layout.columns,
      original_name: Array.isArray(source) ? "" : source.name,
      original_width: decoded.width,
      original_height: decoded.height,
      frame_names: Array.isArray(source) ? source.map((f) => stemOf(f.name)) : undefined,
    },
    sheets,
  };
}

/**
 * Converts and keeps a picture, replacing any of the same name. Several images make one
 * picture, a frame each, and are kept together in a zip as its original.
 */
export async function uploadPicture(
  name: string,
  source: File | File[],
  size = DEFAULT_SIZE,
  progress?: (done: number, of: number) => void,
): Promise<Picture> {
  if (Array.isArray(source) && source.length === 0) throw new Error("There are no images");
  const { picture, sheets } = await convert(source, size, progress);
  let file: File;
  if (Array.isArray(source)) {
    const images = await Promise.all(
      source.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })),
    );
    picture.original_name = `${name}.zip`;
    file = new File([zipImages(images)], picture.original_name, { type: "application/zip" });
  } else {
    file = source;
  }
  const saved = await savePicture({
    path: { name },
    body: {
      picture: new File([JSON.stringify(picture)], "picture.json", {
        type: "application/json",
      }),
      frames: sheets.map((s, n) => new File([s], `frames-${n}.png`, { type: "image/png" })),
      original: new File([file], `original.${originalExtension(file)}`, { type: file.type }),
    },
  });
  if (saved.error || !saved.data) {
    throw new Error(saved.error ? message(saved.error) : `Couldn't save ${name}`);
  }
  return saved.data;
}

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
};

export interface ZippedImage {
  name: string;
  data: Uint8Array;
}

/**
 * The images a picture was made from, in a zip, in order. They're stored without
 * compression, as images are compressed already. Entries are kept by name, so a name used
 * twice, as two images from different folders could be, gets a number.
 */
export function zipImages(images: ZippedImage[]): Uint8Array<ArrayBuffer> {
  const files: Record<string, [Uint8Array, { level: 0 }]> = {};
  for (const { name, data } of images) {
    let unique = name;
    for (let n = 2; unique in files; n++) unique = name.replace(/(\.[^.]*)?$/, ` (${n})$1`);
    files[unique] = [data, { level: 0 }];
  }
  return new Uint8Array(zipSync(files));
}

/** The images in a zip made by `zipImages`, in order */
export function unzipImages(zip: Uint8Array): ZippedImage[] {
  return Object.entries(unzipSync(zip)).map(([name, data]) => ({ name, data }));
}

/** A picture's original file, to convert it again: or the images it was made from */
export async function fetchOriginal(picture: Picture): Promise<File | File[]> {
  const response = await fetch(`/api/picture/${encodeURIComponent(picture.name)}/original`);
  if (!response.ok) throw new Error(`Couldn't fetch the original of ${picture.name}`);
  const blob = await response.blob();
  if (!picture.frame_names) return new File([blob], picture.original_name, { type: blob.type });
  return unzipImages(new Uint8Array(await blob.arrayBuffer())).map(
    ({ name, data }) =>
      new File([new Uint8Array(data)], name, {
        type: IMAGE_TYPES[/\.([a-z]+)$/i.exec(name)?.[1].toLowerCase() ?? ""] ?? "",
      }),
  );
}

/** Every frame of a picture, as pixels */
export async function loadFrames(picture: Picture): Promise<ImageData[]> {
  const count = picture.durations_ms.length;
  const sheets = await Promise.all(
    Array.from({ length: Math.ceil(count / picture.frames_per_sheet) }, async (_, n) => {
      const response = await fetch(
        `/api/picture/${encodeURIComponent(picture.name)}/frames-${n}.png`,
      );
      if (!response.ok) throw new Error(`Couldn't fetch the frames of ${picture.name}`);
      const image = await createImageBitmap(await response.blob(), {
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      });
      return pixelsOf(image, image.width, image.height);
    }),
  );
  return Array.from({ length: count }, (_, frame) => {
    const { sheet, x, y } = frameAt(picture, frame);
    const source = sheets[sheet];
    const out = new Uint8ClampedArray(picture.width * picture.height * 4);
    for (let row = 0; row < picture.height; row++) {
      const start = ((y + row) * source.width + x) * 4;
      out.set(source.data.subarray(start, start + picture.width * 4), row * picture.width * 4);
    }
    return new ImageData(out, picture.width, picture.height);
  });
}

/** The frame showing `ms` into a picture, going round again after the last */
export function frameAtTime(picture: Picture, ms: number, loop = true): number {
  const total = picture.durations_ms.reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;
  let at = loop ? ((ms % total) + total) % total : Math.min(Math.max(ms, 0), total - 1);
  for (let i = 0; i < picture.durations_ms.length; i++) {
    if (at < picture.durations_ms[i]) return i;
    at -= picture.durations_ms[i];
  }
  return picture.durations_ms.length - 1;
}
