import type { Compared } from "#lib/client/index.js";

import { describe, expect, it } from "vitest";

import {
  canGo,
  countOf,
  describeDifference,
  groupByKind,
  planCopy,
  remember,
  REMEMBERED,
} from "#lib/sync.js";

const item = (c: Partial<Compared>): Compared => ({
  kind: "sequence",
  name: "a.fseq",
  difference: "same",
  ...c,
});

describe("remember", () => {
  it("puts the latest first, once", () => {
    expect(remember(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    expect(remember(["a"], " c ")).toEqual(["c", "a"]);
  });
  it("forgets the oldest", () => {
    const many = Array.from({ length: REMEMBERED }, (_, i) => `${i}`);
    expect(remember(many, "new")).toEqual(["new", ...many.slice(0, REMEMBERED - 1)]);
  });
  it("ignores nothing", () => {
    expect(remember(["a"], "  ")).toEqual(["a"]);
  });
});

describe("groupByKind", () => {
  it("groups in the order kinds are shown, counting the same ones", () => {
    const groups = groupByKind([
      item({ kind: "sequence", name: "a", difference: "only_here" }),
      item({ kind: "sequence", name: "b" }),
      item({ kind: "layout", name: "Layout", difference: "different" }),
      item({ kind: "audio", name: "x.mp3" }),
    ]);
    expect(groups.map((g) => [g.name, g.differences.map((d) => d.name), g.same])).toEqual([
      ["Layout", ["Layout"], 0],
      ["Audio files", [], 1],
      ["Sequences", ["a"], 1],
    ]);
  });
});

describe("describeDifference", () => {
  it("says which side changed last", () => {
    const d = (here: string, there: string) =>
      describeDifference(
        item({ difference: "different", here_modified: here, there_modified: there }),
        "pi:3000",
      );
    expect(d("2026-12-02T10:00:00Z", "2026-12-01T10:00:00Z")).toBe(
      "Different, changed here more recently",
    );
    expect(d("2026-12-01T10:00:00Z", "2026-12-02T10:00:00Z")).toBe(
      "Different, changed on pi:3000 more recently",
    );
  });
  it("doesn't guess without times", () => {
    expect(describeDifference(item({ difference: "different" }), "pi")).toBe("Different");
  });
  it("says which side has it", () => {
    expect(describeDifference(item({ difference: "only_here" }), "pi")).toBe(
      "Only here, not on pi",
    );
    expect(describeDifference(item({ difference: "only_there" }), "pi")).toBe("Only on pi");
  });
});

describe("countOf", () => {
  it("counts in words", () => {
    expect(countOf("scene", 4)).toBe("4 scenes");
    expect(countOf("mesh", 1)).toBe("1 house model");
    expect(countOf("audio", 2)).toBe("2 audio files");
    expect(countOf("layout", 1)).toBe("the layout");
  });
});

describe("copying", () => {
  const layout = item({ kind: "layout", name: "Layout", difference: "different" });
  const onlyHere = item({ kind: "scene", name: "Front", difference: "only_here" });
  const onlyThere = item({ kind: "mesh", name: "home.glb", difference: "only_there" });
  const same = item({ kind: "scene", name: "Side" });
  const notYet = item({ kind: "sequence", name: "a.fseq", difference: "different" });

  it("only goes where there's something to copy", () => {
    expect(canGo(layout, "push") && canGo(layout, "pull")).toBe(true);
    expect([canGo(onlyHere, "push"), canGo(onlyHere, "pull")]).toEqual([true, false]);
    expect([canGo(onlyThere, "push"), canGo(onlyThere, "pull")]).toEqual([false, true]);
    expect(canGo(same, "push") || canGo(same, "pull")).toBe(false);
  });
  it("not kinds that can't be copied yet", () => {
    expect(canGo(notYet, "push") || canGo(notYet, "pull")).toBe(false);
  });
  it("says what's replaced and what's added", () => {
    const plan = planCopy([layout, onlyHere, onlyThere, same, notYet], "push");
    expect(plan.going.map((i) => i.name)).toEqual(["Layout", "Front"]);
    expect(plan.replaces.map((i) => i.name)).toEqual(["Layout"]);
    expect(plan.adds.map((i) => i.name)).toEqual(["Front"]);
  });
});
