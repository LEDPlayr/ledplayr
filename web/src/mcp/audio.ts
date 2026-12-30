/**
 * Decoding and mixing audio without a browser. MP3, FLAC, Ogg Vorbis and WAV are decoded
 * here, and anything else by `ffmpeg`, if it's installed.
 */
import { FLACDecoder } from "@wasm-audio-decoders/flac";
import { OggVorbisDecoder } from "@wasm-audio-decoders/ogg-vorbis";
import { MPEGDecoder } from "mpg123-decoder";

import { findProgram, inTempDir, run } from "./programs.js";

/** Decoded audio, with the parts of the browser's `AudioBuffer` that are used */
export class Sound {
  constructor(
    readonly channels: Float32Array[],
    readonly sampleRate: number,
  ) {}
  get numberOfChannels() {
    return this.channels.length;
  }
  get length() {
    return this.channels[0]?.length ?? 0;
  }
  getChannelData(channel: number) {
    return this.channels[channel];
  }
  copyToChannel(from: Float32Array, channel: number) {
    this.channels[channel].set(from);
  }
}

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

/** Reads uncompressed WAV, or `undefined` if it's some other kind */
export function readWav(bytes: Uint8Array): Sound | undefined {
  if (ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WAVE") return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let format = 0;
  let count = 0;
  let rate = 0;
  let bits = 0;
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = ascii(bytes, at, 4);
    const size = view.getUint32(at + 4, true);
    const start = at + 8;
    if (id === "fmt ") {
      format = view.getUint16(start, true);
      count = view.getUint16(start + 2, true);
      rate = view.getUint32(start + 4, true);
      bits = view.getUint16(start + 14, true);
      // "Extensible" says what it really is further on
      if (format === 0xfffe && size >= 26) format = view.getUint16(start + 24, true);
    } else if (id === "data") {
      const width = bits / 8;
      const read =
        format === 3 && bits === 32
          ? (o: number) => view.getFloat32(o, true)
          : format !== 1
            ? undefined
            : bits === 16
              ? (o: number) => view.getInt16(o, true) / 0x8000
              : bits === 24
                ? (o: number) =>
                    ((view.getInt8(o + 2) << 16) | view.getUint16(o, true)) / 0x800000
                : bits === 32
                  ? (o: number) => view.getInt32(o, true) / 0x80000000
                  : undefined;
      if (!read || count === 0) return undefined;
      const length = Math.floor(Math.min(size, bytes.length - start) / (width * count));
      const channels = Array.from({ length: count }, (_, c) =>
        Float32Array.from({ length }, (_, i) => read(start + (i * count + c) * width)),
      );
      return new Sound(channels, rate);
    }
    // Chunks are padded to an even length
    at = start + size + (size % 2);
  }
  return undefined;
}

const isMp3 = (b: Uint8Array) =>
  ascii(b, 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2);

interface Decoded {
  channelData: Float32Array[];
  sampleRate: number;
}

async function readCompressed(bytes: Uint8Array): Promise<Decoded | undefined> {
  if (isMp3(bytes)) {
    const decoder = new MPEGDecoder();
    await decoder.ready;
    try {
      return decoder.decode(bytes);
    } finally {
      decoder.free();
    }
  }
  const Decoder =
    ascii(bytes, 0, 4) === "fLaC"
      ? FLACDecoder
      : ascii(bytes, 0, 4) === "OggS"
        ? OggVorbisDecoder
        : undefined;
  if (!Decoder) return undefined;
  const decoder = new Decoder();
  await decoder.ready;
  try {
    return await decoder.decodeFile(bytes);
  } finally {
    decoder.free();
  }
}

const FFMPEG_RATE = 44100;

function readWithFfmpeg(ffmpeg: string, bytes: Uint8Array): Promise<Sound> {
  // From a file, as MP4s often can't be read from a pipe
  return inTempDir(async (dir, write) => {
    const file = await write("audio", bytes);
    const out = await run(
      ffmpeg,
      // prettier-ignore
      ["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", `${FFMPEG_RATE}`, "-f", "f32le", "pipe:1"],
      { cwd: dir },
    );
    const samples = new Float32Array(Math.floor(out.length / 4));
    new Uint8Array(samples.buffer).set(out.subarray(0, samples.length * 4));
    return new Sound([samples], FFMPEG_RATE);
  });
}

export async function decodeSound(bytes: Uint8Array): Promise<Sound> {
  const wav = readWav(bytes);
  if (wav) return wav;
  const decoded = await readCompressed(bytes).catch(() => undefined);
  if (decoded && decoded.channelData[0]?.length > 0) {
    return new Sound(decoded.channelData, decoded.sampleRate);
  }
  const ffmpeg = await findProgram("ffmpeg");
  if (ffmpeg) return readWithFfmpeg(ffmpeg, bytes);
  throw new Error(
    "That kind of audio can't be read. MP3, FLAC, Ogg Vorbis and WAV can, and most others can once ffmpeg is installed.",
  );
}

/** How many samples either side of a point are used to work out what's there */
const REACH = 16;

/** The sound at another sample rate, by windowed sinc interpolation */
export function resample(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return samples;
  const out = new Float32Array(Math.round((samples.length * to) / from));
  // Going down, what's too high for the new rate is filtered out
  const cutoff = Math.min(1, to / from);
  const reach = Math.ceil(REACH / cutoff);
  for (let i = 0; i < out.length; i++) {
    const at = (i * from) / to;
    const middle = Math.floor(at);
    let sum = 0;
    let weight = 0;
    for (let j = middle - reach + 1; j <= middle + reach; j++) {
      const x = at - j;
      const angle = Math.PI * x * cutoff;
      const sinc = x === 0 ? 1 : Math.sin(angle) / angle;
      const w = sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / (reach + 1)));
      weight += w;
      if (j >= 0 && j < samples.length) sum += samples[j] * w;
    }
    out[i] = sum / weight;
  }
  return out;
}
