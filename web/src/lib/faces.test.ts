import type { Picture } from "#lib/client/index.js";

import { describe, expect, it } from "vitest";

import { commonName, faceOf, frameShape, MOUTH_SHAPES } from "#lib/faces.js";

const picture = (frame_names?: string[]): Picture => ({
  name: "face",
  width: 32,
  height: 32,
  durations_ms: (frame_names ?? ["one"]).map(() => 1000),
  frames_per_sheet: 20,
  columns: 5,
  original_name: "face.zip",
  original_width: 32,
  original_height: 32,
  frame_names,
});

/** A face as xLights downloads one: every shape, with eyes open and closed */
const XLIGHTS = MOUTH_SHAPES.flatMap((s) => [
  `Santa05_${s.toLowerCase()}_ec`,
  `Santa05_${s.toLowerCase()}_eo`,
]);

describe("faces", () => {
  it("recognise xLights' names", () => {
    expect(frameShape("Santa05_ai_eo")).toEqual({ shape: "AI", eyes: "open" });
    expect(frameShape("Santa05_e_ec")).toEqual({ shape: "E", eyes: "closed" });
    expect(frameShape("Santa05_etc_eo")).toEqual({ shape: "etc", eyes: "open" });
    expect(frameShape("Santa05_rest_ec")).toEqual({ shape: "rest", eyes: "closed" });
  });

  it("recognise a name that's only a shape, with eyes open", () => {
    expect(frameShape("mbp")).toEqual({ shape: "MBP", eyes: "open" });
    expect(frameShape("WQ closed")).toEqual({ shape: "WQ", eyes: "closed" });
    expect(frameShape("santa")).toBeUndefined();
  });

  it("find every shape with both eyes in an xLights face", () => {
    const face = faceOf(picture(XLIGHTS));
    expect(face?.missing).toEqual([]);
    expect(Object.keys(face?.open ?? {})).toHaveLength(10);
    expect(Object.keys(face?.closed ?? {})).toHaveLength(10);
    expect(face?.open.AI).toBe(1);
    expect(face?.closed.AI).toBe(0);
  });

  it("say which shapes a face is missing", () => {
    const face = faceOf(picture(["ai", "e", "o", "rest_ec"]));
    expect(face?.missing).toEqual(["U", "WQ", "MBP", "FV", "L", "etc"]);
    expect(face?.closed.rest).toBe(3);
  });

  it("aren't pictures without shape names", () => {
    expect(faceOf(picture())).toBeUndefined();
    expect(faceOf(picture(["santa", "sleigh"]))).toBeUndefined();
  });

  it("are named for what their images have in common", () => {
    expect(commonName(XLIGHTS.map((n) => `${n}.png`))).toBe("Santa05");
    expect(commonName(["a/b/mouth-ai.png", "mouth-e.png"])).toBe("mouth");
    expect(commonName(["ai.png", "e.png"])).toBe("");
  });
});
