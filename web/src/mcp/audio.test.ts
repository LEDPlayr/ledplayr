import { expect, it } from "vitest";

import { encodeWav } from "#lib/audioMixdown.js";
import { readWav, resample } from "./audio.js";
import { serverAddress } from "./browser.js";
import { patiently } from "./jobs.js";
import { Canvas, encodePng } from "./png.js";

const tone = (rate: number, hertz: number) =>
  Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * hertz * i) / rate) / 2);

it("reads the WAV that baking writes", async () => {
  const sound = readWav(new Uint8Array(await encodeWav(tone(8000, 100), 8000).arrayBuffer()))!;
  expect(sound.sampleRate).toBe(8000);
  expect(sound.length).toBe(8000);
  expect(sound.channels[0][20]).toBeCloseTo(0.5, 3);
});

it("doesn't mistake other files for WAV", () => {
  expect(readWav(new TextEncoder().encode("RIFF1234AVI and more"))).toBeUndefined();
});

it("changes the sample rate without changing the sound", () => {
  for (const [from, to] of [
    [48000, 44100],
    [22050, 44100],
  ]) {
    const out = resample(tone(from, 440), from, to);
    const wanted = tone(to, 440);
    expect(out).toHaveLength(to);
    for (let i = 100; i < to - 100; i += 97) expect(out[i]).toBeCloseTo(wanted[i], 2);
  }
});

it("drops what's too high for a lower rate, rather than letting it fold back", () => {
  const out = resample(tone(48000, 15000), 48000, 16000);
  expect(Math.max(...out.subarray(100, 15900))).toBeLessThan(0.02);
});

it("writes a PNG of the right size", () => {
  const png = encodePng(new Canvas(7, 3));
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([7, 3]);
});

it("takes the addresses the Sync page does", () => {
  expect(serverAddress("ledplayr.local")).toBe("http://ledplayr.local:3000");
  expect(serverAddress("192.168.1.20:8080")).toBe("http://192.168.1.20:8080");
  expect(serverAddress("https://lights.example/")).toBe("https://lights.example");
});

it("carries on with slow work when it's asked for again", async () => {
  let finish = (_: string) => {};
  let started = 0;
  const work = () => {
    started++;
    return new Promise<string>((resolve) => (finish = resolve));
  };
  expect(await patiently("slow", work, 5)).toHaveProperty("still_working");
  finish("done");
  expect(await patiently("slow", work, 1000)).toBe("done");
  expect(started).toBe(1);
  // It's forgotten once it's been given, so asking again does it again
  const failing = () => Promise.reject(new Error("no"));
  await expect(patiently("slow", failing, 1000)).rejects.toThrow("no");
});
