import type { Compared, SyncKind } from "#lib/client/index.js";

/** What each kind is called, in the order they're shown */
const kindNames: Record<SyncKind, [one: string, many: string]> = {
  layout: ["Layout", "Layout"],
  mesh: ["House model", "House models"],
  scene: ["Scene", "Scenes"],
  project: ["Project", "Projects"],
  picture: ["Picture", "Pictures"],
  audio: ["Audio file", "Audio files"],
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

/** The kinds that can be copied so far */
const COPYABLE: SyncKind[] = ["layout", "mesh", "scene"];

export function canCopy(item: Compared): boolean {
  return COPYABLE.includes(item.kind);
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
