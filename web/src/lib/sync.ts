import type { Compared, SyncKind } from "#lib/client/index.js";

/** What each kind is called, in the order they're shown */
const kindNames: Record<SyncKind, [one: string, many: string]> = {
  layout: ["Layout", "Layout"],
  mesh: ["House model", "House models"],
  scene: ["Scene", "Scenes"],
  audio: ["Audio file", "Audio files"],
  picture: ["Picture", "Pictures"],
  project: ["Project", "Projects"],
  sequence: ["Sequence", "Sequences"],
  playlist: ["Playlist", "Playlists"],
  schedule: ["Schedule", "Schedules"],
  button: ["Button", "Buttons"],
};

/** How many addresses are remembered */
export const REMEMBERED = 5;

/** Puts an address first, without repeating it, keeping only the latest few */
export function remember(addresses: string[], address: string): string[] {
  const a = address.trim();
  if (!a) return addresses;
  return [a, ...addresses.filter((x) => x !== a)].slice(0, REMEMBERED);
}

export interface KindGroup {
  kind: SyncKind;
  name: string;
  /** Different, or only on one side */
  differences: Compared[];
  same: number;
}

/** The comparison by kind, in the order kinds are shown, leaving out kinds neither has */
export function groupByKind(items: Compared[]): KindGroup[] {
  return (Object.keys(kindNames) as SyncKind[]).flatMap((kind) => {
    const ofKind = items.filter((i) => i.kind === kind);
    if (ofKind.length === 0) return [];
    return [
      {
        kind,
        name: kindNames[kind][1],
        differences: ofKind.filter((i) => i.difference !== "same"),
        same: ofKind.filter((i) => i.difference === "same").length,
      },
    ];
  });
}

/** How a thing differs, in words */
export function describeDifference(item: Compared, there: string): string {
  switch (item.difference) {
    case "same":
      return "The same";
    case "only_here":
      return `Only here, not on ${there}`;
    case "only_there":
      return `Only on ${there}`;
    case "different": {
      const here = item.here_modified ? Date.parse(item.here_modified) : NaN;
      const other = item.there_modified ? Date.parse(item.there_modified) : NaN;
      if (here > other) return "Different, changed here more recently";
      if (other > here) return `Different, changed on ${there} more recently`;
      return "Different";
    }
  }
}

/** What one of a kind is called, like "Audio file" */
export function kindName(kind: SyncKind): string {
  return kindNames[kind][0];
}

/** How many there are of a kind, like "4 scenes" */
export function countOf(kind: SyncKind, n: number): string {
  if (kind === "layout") return "the layout";
  const [one, many] = kindNames[kind];
  return n === 1 ? `1 ${one.toLowerCase()}` : `${n} ${many.toLowerCase()}`;
}

/** A thing's name, as it's shown */
export function itemName(item: Compared): string {
  return item.kind === "button" ? `Button ${item.name}` : item.name;
}

export type Direction = "push" | "pull";

/**
 * Whether it can be copied. A button can only be given what another one does: it's
 * added when it first connects to an LEDPlayr, so it has to be on both.
 */
export function canCopy(item: Compared): boolean {
  return item.kind !== "button" || item.difference === "different";
}

/** Whether there's something to copy that way */
export function canGo(item: Compared, direction: Direction): boolean {
  if (!canCopy(item) || item.difference === "same") return false;
  return direction === "push"
    ? item.difference !== "only_there"
    : item.difference !== "only_here";
}

/** What copying would do on the side it goes to */
export function planCopy(items: Compared[], direction: Direction) {
  const going = items.filter((i) => canGo(i, direction));
  return {
    going,
    replaces: going.filter((i) => i.difference === "different"),
    adds: going.filter((i) => i.difference !== "different"),
  };
}

/** A key for a thing, for choosing several */
export function keyOf(item: { kind: SyncKind; name: string }): string {
  return `${item.kind}:${item.name}`;
}

/**
 * What the things being copied use that the other side doesn't have, or has
 * differently, and so could be copied with them. Follows what those use in turn.
 */
export function neededFor(
  going: Compared[],
  all: Compared[],
  direction: Direction,
): Compared[] {
  const byKey = new Map(all.map((i) => [keyOf(i), i]));
  const chosen = new Set(going.map(keyOf));
  const needed: Compared[] = [];
  const queue = [...going];
  while (queue.length > 0) {
    const item = queue.shift()!;
    const needs = direction === "push" ? item.here_needs : item.there_needs;
    for (const need of needs) {
      const key = keyOf(need);
      const other = byKey.get(key);
      if (chosen.has(key) || !other || !canGo(other, direction)) continue;
      chosen.add(key);
      needed.push(other);
      queue.push(other);
    }
  }
  return needed;
}

/**
 * Which of what's needed start left out: a layout that's only different, as it may
 * have been fixed on the other side. One that isn't there at all is needed.
 */
export function leftOutAtFirst(needed: Compared[]): string[] {
  return needed.filter((n) => n.kind === "layout" && n.difference === "different").map(keyOf);
}

/** Whether copying these would use a layout that's different on the other side */
export function layoutMatters(going: Compared[], all: Compared[]): boolean {
  const layout = all.find((i) => i.kind === "layout");
  return (
    layout?.difference === "different" &&
    !going.some((i) => i.kind === "layout") &&
    going.some((i) => i.kind === "project" || i.kind === "sequence")
  );
}

/** The keys of the things that can be chosen to copy */
export function choosable(items: Compared[]): string[] {
  return items.filter((i) => i.difference !== "same" && canCopy(i)).map(keyOf);
}

/** How many of `keys` are chosen: none, some or all */
export function chosenState(chosen: string[], keys: string[]): "none" | "some" | "all" {
  const n = keys.filter((k) => chosen.includes(k)).length;
  if (n === 0 || keys.length === 0) return "none";
  return n === keys.length ? "all" : "some";
}

/** Chooses all of `keys`, or none of them if they're all chosen already */
export function toggleAll(chosen: string[], keys: string[]): string[] {
  return chosenState(chosen, keys) === "all"
    ? chosen.filter((k) => !keys.includes(k))
    : [...chosen, ...keys.filter((k) => !chosen.includes(k))];
}
