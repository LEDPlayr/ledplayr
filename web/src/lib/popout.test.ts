import { describe, expect, it } from "vitest";

import { GONE_AFTER_MS, HEARTBEAT_MS, isOpen } from "#lib/popout.js";

describe("isOpen", () => {
  it("is closed until the pop-out's been heard from", () => {
    expect(isOpen(undefined, 10_000)).toBe(false);
  });

  it("stays open between heartbeats, even with one missed", () => {
    expect(isOpen(10_000, 10_000 + 2 * HEARTBEAT_MS)).toBe(true);
  });

  it("closes once the pop-out stops answering", () => {
    expect(isOpen(10_000, 10_000 + GONE_AFTER_MS)).toBe(false);
  });
});
