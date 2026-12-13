import type { Face } from "#lib/faces.js";
import type { LyricsTrack } from "#lib/lipSync.js";

import { describe, expect, it, vi } from "vitest";

import { eyesAt, faceFrame, shapeAt, trackFor } from "#lib/faceEffect.js";

vi.mock("#lib/pictureEffect.js", () => ({ drawFrame: vi.fn(), loadedPicture: vi.fn() }));

const track = (id: string): LyricsTrack => ({
  id,
  name: id,
  spellings: {},
  phrases: [
    {
      id: "p",
      text: "Ho",
      start_frame: 10,
      length_frames: 10,
      words: [
        {
          text: "Ho",
          start_frame: 10,
          length_frames: 10,
          shapes: [
            { shape: "etc", start_frame: 10, length_frames: 1 },
            { shape: "O", start_frame: 11, length_frames: 9 },
          ],
        },
      ],
    },
  ],
});

describe("the mouth", () => {
  it("follows the track, and rests when nothing's sung", () => {
    const santa = track("santa");
    expect([9, 10, 11, 19, 20].map((f) => shapeAt(santa, f))).toEqual([
      "rest",
      "etc",
      "O",
      "O",
      "rest",
    ]);
    expect(shapeAt(undefined, 11)).toBe("rest");
  });

  it("follows the first track when none is chosen, or the chosen one has gone", () => {
    const tracks = [track("a"), track("b")];
    expect(trackFor(tracks, "b")?.id).toBe("b");
    expect(trackFor(tracks, "")?.id).toBe("a");
    expect(trackFor(tracks, "gone")?.id).toBe("a");
    expect(trackFor([], "")).toBeUndefined();
  });
});

describe("the eyes", () => {
  it("stay as they're set", () => {
    expect(eyesAt("open", 1, 1234)).toBe("open");
    expect(eyesAt("closed", 1, 1234)).toBe("closed");
  });

  it("blink for a moment every few seconds, the same each time", () => {
    const closed = (seed: number) =>
      Array.from({ length: 60_000 / 25 }, (_, i) => eyesAt("blink", seed, i * 25)).filter(
        (e) => e === "closed",
      ).length;
    // 15 blinks a minute, each 150 ms
    expect(closed(1)).toBe(15 * 6);
    expect(closed(1)).toBe(closed(1));
    const when = (seed: number) =>
      Array.from({ length: 400 }, (_, i) => eyesAt("blink", seed, i * 25)).indexOf("closed");
    expect(when(1)).not.toBe(when(2));
  });
});

describe("a face's frames", () => {
  const face: Face = {
    open: { AI: 0, rest: 2, O: 4 },
    closed: { AI: 1, rest: 3 },
    missing: ["E", "U", "WQ", "MBP", "FV", "L", "etc"],
  };

  it("show the shape with the eyes", () => {
    expect(faceFrame(face, "AI", "open")).toBe(0);
    expect(faceFrame(face, "AI", "closed")).toBe(1);
  });

  it("use the other eyes when a shape has only one", () => {
    expect(faceFrame(face, "O", "closed")).toBe(4);
  });

  it("use the nearest shape a face has", () => {
    expect(faceFrame(face, "E", "open")).toBe(0);
    expect(faceFrame(face, "U", "open")).toBe(4);
    expect(faceFrame(face, "MBP", "closed")).toBe(3);
    expect(faceFrame(face, "etc", "open")).toBe(2);
  });

  it("are the first frame for a picture that isn't a face", () => {
    expect(faceFrame(undefined, "AI", "open")).toBe(0);
  });
});
