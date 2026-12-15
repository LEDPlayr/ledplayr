import { describe, expect, it } from "vitest";

import { showClock, wallClock } from "./clock";

describe("wallClock", () => {
  // 22:00 UTC on 14 December 2026
  const at = new Date(Date.UTC(2026, 11, 14, 22, 0, 0));

  it("reads the clock in the zone given, whatever the browser's is", () => {
    expect(wallClock(at, "America/New_York")).toBe("2026-12-14T17:00:00");
    expect(wallClock(at, "Asia/Tokyo")).toBe("2026-12-15T07:00:00");
    expect(wallClock(at, "UTC")).toBe("2026-12-14T22:00:00");
  });

  it("uses a 24-hour clock, with midnight as 00", () => {
    expect(wallClock(new Date(Date.UTC(2026, 11, 14, 0, 5, 9)), "UTC")).toBe(
      "2026-12-14T00:05:09",
    );
  });
});

describe("showClock", () => {
  it("shows the time on the clock in the zone given", () => {
    const shown = showClock("2026-12-14T17:00:00-05:00", "America/New_York");
    expect(shown).toContain("2026");
    expect(shown).toMatch(/17:00:00|5:00:00/);
  });

  it("shows the time as given if the zone isn't known", () => {
    expect(showClock("2026-12-14T17:00:00-05:00", "Unknown")).toBe("2026-12-14 17:00:00");
  });
});
