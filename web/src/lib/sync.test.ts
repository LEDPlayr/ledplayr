import type { Compared } from "#lib/client/index.js";

import { describe, expect, it } from "vitest";

import {
  canGo,
  choosable,
  chosenState,
  countOf,
  describeDifference,
  groupByKind,
  layoutMatters,
  leftOutAtFirst,
  neededFor,
  planCopy,
  remember,
  REMEMBERED,
  toggleAll,
} from "#lib/sync.js";

const item = (c: Partial<Compared>): Compared => ({
  kind: "sequence",
  name: "a.fseq",
  difference: "same",
  here_needs: [],
  there_needs: [],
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
  const notYet = item({ kind: "button", name: "1", difference: "only_here" });

  it("only goes where there's something to copy", () => {
    expect(canGo(layout, "push") && canGo(layout, "pull")).toBe(true);
    expect([canGo(onlyHere, "push"), canGo(onlyHere, "pull")]).toEqual([true, false]);
    expect([canGo(onlyThere, "push"), canGo(onlyThere, "pull")]).toEqual([false, true]);
    expect(canGo(same, "push") || canGo(same, "pull")).toBe(false);
  });
  it("not a button that isn't on both", () => {
    expect(canGo(notYet, "push") || canGo(notYet, "pull")).toBe(false);
  });
  it("says what's replaced and what's added", () => {
    const plan = planCopy([layout, onlyHere, onlyThere, same, notYet], "push");
    expect(plan.going.map((i) => i.name)).toEqual(["Layout", "Front"]);
    expect(plan.replaces.map((i) => i.name)).toEqual(["Layout"]);
    expect(plan.adds.map((i) => i.name)).toEqual(["Front"]);
  });
});

describe("neededFor", () => {
  const song = item({ kind: "audio", name: "song.mp3", difference: "only_here" });
  const santa = item({ kind: "picture", name: "santa", difference: "different" });
  const front = item({ kind: "scene", name: "Front" });
  const project = item({
    kind: "project",
    name: "Show",
    difference: "only_here",
    here_needs: [
      { kind: "audio", name: "song.mp3" },
      { kind: "picture", name: "santa" },
      { kind: "scene", name: "Front" },
      { kind: "picture", name: "missing" },
    ],
  });
  const seq = item({
    name: "show.fseq",
    difference: "different",
    here_needs: [{ kind: "audio", name: "song.mp3" }],
    there_needs: [{ kind: "audio", name: "song.mp3" }],
  });
  const all = [song, santa, front, project, seq];

  it("offers what isn't the same there, once", () => {
    expect(neededFor([project, seq], all, "push").map((i) => i.name)).toEqual([
      "song.mp3",
      "santa",
    ]);
  });
  it("not what's already going", () => {
    expect(neededFor([project, song], all, "push").map((i) => i.name)).toEqual(["santa"]);
  });
  it("only what can go that way", () => {
    // The song's only here, so it can't be pulled
    expect(neededFor([seq], all, "pull")).toEqual([]);
  });
  it("follows what those need", () => {
    const playlist = item({
      kind: "playlist",
      name: "P",
      difference: "only_here",
      here_needs: [{ kind: "sequence", name: "show.fseq" }],
    });
    // Playlists can't be copied yet, but what they use can
    expect(neededFor([playlist], [...all, playlist], "push").map((i) => i.name)).toEqual([
      "show.fseq",
      "song.mp3",
    ]);
  });
});

describe("layoutMatters", () => {
  const layout = item({ kind: "layout", name: "Layout", difference: "different" });
  const project = item({ kind: "project", name: "Show", difference: "only_here" });
  it("when a project goes without a different layout", () => {
    expect(layoutMatters([project], [layout, project])).toBe(true);
    expect(layoutMatters([project, layout], [layout, project])).toBe(false);
    expect(layoutMatters([project], [{ ...layout, difference: "same" }, project])).toBe(false);
    expect(layoutMatters([layout], [layout, project])).toBe(false);
  });
});

describe("choosing all", () => {
  it("only offers what can be copied and is different", () => {
    expect(
      choosable([
        item({ kind: "scene", name: "A", difference: "different" }),
        item({ kind: "scene", name: "B" }),
        item({ kind: "button", name: "1", difference: "only_here" }),
      ]),
    ).toEqual(["scene:A"]);
  });
  it("says how many are chosen", () => {
    expect(chosenState([], ["a", "b"])).toBe("none");
    expect(chosenState(["a"], ["a", "b"])).toBe("some");
    expect(chosenState(["b", "a", "x"], ["a", "b"])).toBe("all");
    expect(chosenState(["x"], [])).toBe("none");
  });
  it("chooses the rest, or unchooses them all, leaving others alone", () => {
    expect(toggleAll(["x", "a"], ["a", "b"])).toEqual(["x", "a", "b"]);
    expect(toggleAll(["x", "a", "b"], ["a", "b"])).toEqual(["x"]);
  });
});

describe("leftOutAtFirst", () => {
  it("leaves out a layout that's only different", () => {
    const layout = item({ kind: "layout", name: "Layout", difference: "different" });
    const song = item({ kind: "audio", name: "a.mp3", difference: "only_here" });
    expect(leftOutAtFirst([layout, song])).toEqual(["layout:Layout"]);
    expect(leftOutAtFirst([{ ...layout, difference: "only_here" }])).toEqual([]);
  });
});
