import { expect, it } from "vitest";

import { formatTime, rulerMarks, snapTo } from "#lib/timecode.js";

it("shows frames as minutes, seconds and hundredths", () => {
  expect(formatTime(0, 25)).toBe("0:00.00");
  expect(formatTime(130, 25)).toBe("0:03.25");
  expect(formatTime(2401, 25)).toBe("1:00.03");
  expect(formatTime(7, 40)).toBe("0:00.28");
});

it("spaces the ruler's marks to fit the zoom", () => {
  // 4 px a frame: every 20 frames is 80 px, every 10 would be too close
  expect(rulerMarks(100, 4, 25, "frames").map((m) => m.frame)).toEqual([
    0, 20, 40, 60, 80, 100,
  ]);
  // Zoomed right out, a mark every 100 frames
  expect(rulerMarks(450, 1, 25, "frames").map((m) => m.label)).toEqual([
    "0",
    "100",
    "200",
    "300",
    "400",
  ]);
});

it("marks seconds, wherever they fall between frames", () => {
  // 40 frames a second at 4 px a frame is 160 px a second, so half seconds fit
  expect(rulerMarks(80, 4, 25, "seconds").map((m) => [m.frame, m.label])).toEqual([
    [0, "0:00"],
    [20, "0:00.50"],
    [40, "0:01"],
    [60, "0:01.50"],
    [80, "0:02"],
  ]);
  // 25 frames a second: a quarter of a second is 6.25 frames
  expect(rulerMarks(25, 10, 40, "seconds")[1]).toEqual({ frame: 6.25, label: "0:00.25" });
  // Long shows, zoomed out, in minutes
  const long = rulerMarks(40 * 600, 1, 25, "seconds");
  expect(long[1]).toEqual({ frame: 40 * 2, label: "0:02" });
  expect(long.at(-1)?.label).toBe("10:00");
});

it("snaps to frames or seconds, like the ruler", () => {
  // At the usual zoom, every 5 frames, as before
  expect(snapTo(12, 4, 25, "frames")).toBe(10);
  expect(snapTo(13, 4, 25, "frames")).toBe(15);
  // A tenth of a second at 40 fps is 4 frames
  expect(snapTo(13, 4, 25, "seconds")).toBe(12);
  // At 25 fps, a quarter of a second is 6.25 frames, so the nearest frame to it
  expect([3, 7, 13, 19].map((f) => snapTo(f, 3, 40, "seconds"))).toEqual([0, 6, 13, 19]);
  // Zoomed out, coarser: whole seconds
  expect(snapTo(57, 0.5, 25, "seconds")).toBe(40);
});
