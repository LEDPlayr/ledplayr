import { beforeEach, expect, test, vi } from "vitest";

import { Transport } from "#lib/editorTransport.svelte.js";
import { audio, clip, project } from "#lib/testProjects.js";

vi.mock("#lib/utils.js", () => ({ notify: vi.fn() }));

// Animation frames, run by hand, on a clock that's set by hand
let frames: (() => void)[] = [];
let now = 0;
beforeEach(() => {
  frames = [];
  now = 0;
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => frames.push(f));
  vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
  vi.spyOn(performance, "now").mockImplementation(() => now);
});

/** Runs the next animation frame, `ms` from the last */
function after(ms: number) {
  now += ms;
  const next = frames;
  frames = [];
  for (const f of next) f();
}

/** An `<audio>`, as much of one as the transport uses */
function audioElement() {
  const listeners = new Map<string, () => void>();
  const el = {
    src: "",
    currentTime: 0,
    duration: 10,
    paused: true,
    play: vi.fn(async () => void (el.paused = false)),
    pause: vi.fn(() => void (el.paused = true)),
    addEventListener: (type: string, f: () => void) => listeners.set(type, f),
    removeEventListener: (type: string) => listeners.delete(type),
    fire: (type: string) => listeners.get(type)?.(),
  };
  return el;
}

/** 25ms frames, 100 of them, with a second of audio from frame 40 */
function setUp() {
  const p = project([clip("a", 0, 100)]);
  p.audio_clips = [audio("song", 40, 40)];
  const moves = vi.fn();
  const transport = new Transport(() => p, moves);
  const el = audioElement();
  transport.audio = el as unknown as HTMLAudioElement;
  return { p, transport, el, moves };
}

test("playing moves the playhead with the clock, skipping frames it was too slow to draw", () => {
  const { transport, moves } = setUp();
  transport.togglePlaying();
  expect(transport.playing).toBe(true);
  after(10);
  expect(transport.currentFrame).toBe(0);
  after(20);
  expect(transport.currentFrame).toBe(1);
  after(100);
  expect(transport.currentFrame).toBe(5);
  // Each move is passed on, as is starting
  expect(moves).toHaveBeenCalledTimes(3);
});

test("the playhead goes back to the start after the end", () => {
  const { transport } = setUp();
  transport.seek(98);
  transport.togglePlaying();
  after(75);
  expect(transport.currentFrame).toBe(1);
});

test("pausing stops the playhead and the audio", () => {
  const { transport, el } = setUp();
  transport.togglePlaying();
  transport.togglePlaying();
  after(1000);
  expect(transport.currentFrame).toBe(0);
  expect(frames).toEqual([]);
  expect(el.pause).toHaveBeenCalled();
});

test("the audio plays its clip from where the playhead is in it", async () => {
  const { transport, el } = setUp();
  transport.seek(60);
  expect(el.src).toBe("/api/media/song.mp3");
  // Not until the browser knows how long it is
  expect(el.currentTime).toBe(0);
  el.fire("loadedmetadata");
  expect(el.currentTime).toBe(0.5);
  expect(el.play).not.toHaveBeenCalled();

  transport.togglePlaying();
  expect(el.play).toHaveBeenCalledOnce();
});

test("small drift while playing is left alone, but a jump is followed", () => {
  const { transport, el } = setUp();
  transport.seek(40);
  el.fire("loadedmetadata");
  transport.togglePlaying();
  el.currentTime = 0.05;
  transport.syncAudio(50);
  expect(el.currentTime).toBe(0.05);
  transport.syncAudio(75);
  expect(el.currentTime).toBe(0.875);
});

test("the audio stops outside its clip, and at its end", () => {
  const { transport, el } = setUp();
  transport.seek(40);
  el.fire("loadedmetadata");
  transport.togglePlaying();
  transport.seek(10);
  expect(el.paused).toBe(true);

  transport.seek(40);
  const stop = transport.watchEnds(el as unknown as HTMLAudioElement);
  el.paused = false;
  el.currentTime = 0.99;
  el.fire("timeupdate");
  expect(el.paused).toBe(true);
  stop();
});

test("a failure to play is reported once, until play's pressed again", async () => {
  const { notify } = await import("#lib/utils.js");
  const { transport, el } = setUp();
  el.play.mockRejectedValue(new Error("no"));
  transport.seek(40);
  el.fire("loadedmetadata");
  transport.togglePlaying();
  after(25);
  after(25);
  await Promise.resolve();
  await Promise.resolve();
  expect(notify).toHaveBeenCalledOnce();
});
