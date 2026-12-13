import type { Button } from "#lib/client/index.js";

import { expect, describe as group, it } from "vitest";

import {
  ago,
  choiceOf,
  choose,
  describe,
  newSettings,
  quiet,
  settingsOf,
} from "#lib/buttons.js";

const button = (fields: Partial<Button> = {}): Button => ({
  ...newSettings("Garden"),
  id: 3,
  key: "Vb7Qk2mXz9RtLp4Hs1NcWe",
  error: "",
  ...fields,
});

group("what a press does", () => {
  it("is one choice, and back", () => {
    const b = newSettings(null);
    for (const choice of ["", "schedule", "stop", "playlist:Carols", "sequence:A: B"]) {
      choose(b, "long", choice);
      expect(choiceOf(b, "long")).toBe(choice);
    }
    expect(b.long_target).toBe("A: B");
    expect(b.short_action).toBe("no_action");
  });

  it("is said in words", () => {
    const b = newSettings(null);
    expect(describe(b, "short")).toBe("Nothing");
    choose(b, "short", "playlist:Carols");
    expect(describe(b, "short")).toBe("Plays Carols");
    choose(b, "double", "schedule");
    expect(describe(b, "double")).toBe("Back to the schedule");
  });

  it("is saved without how the button is", () => {
    const saved = settingsOf(button({ battery: 50, last_heard: 1 }));
    expect(saved).toEqual(newSettings("Garden"));
  });
});

group("being heard from", () => {
  const now = 1_000_000;
  it("says how long ago", () => {
    expect(ago(null, now)).toBe("Never");
    expect(ago(now - 5, now)).toBe("Just now");
    expect(ago(now - 600, now)).toBe("10 min ago");
    expect(ago(now - 3 * 3600, now)).toBe("3 hr ago");
    expect(ago(now - 3 * 86400, now)).toBe("3 days ago");
  });

  it("marks a button quiet after 15 minutes, or if it's never been heard", () => {
    expect(quiet(button(), now)).toBe(true);
    expect(quiet(button({ last_heard: now - 14 * 60 }), now)).toBe(false);
    expect(quiet(button({ last_heard: now - 16 * 60 }), now)).toBe(true);
  });
});
