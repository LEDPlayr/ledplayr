import type { Vector3 } from "three";

/**
 * One length of wire, as points close enough together to follow its curves.
 * A closed one joins back up, and starts and ends with the same point.
 */
export interface Wire {
  points: Vector3[];
  closed: boolean;
  /** Distances along the wire that have no lights, from the start to the end of each */
  unlit?: [number, number][];
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** How far along the wire each point is */
export function distances(points: Vector3[]): number[] {
  let total = 0;
  return points.map((p, i) => (total += i > 0 ? p.distanceTo(points[i - 1]) : 0));
}

/** The length of the wire that has lights on it */
export function wireLength({ points, unlit = [] }: Wire): number {
  const dark = unlit.reduce((total, [from, to]) => total + to - from, 0);
  return (distances(points).at(-1) ?? 0) - dark;
}

/** How far along the wire something is, from how far along the parts with lights */
function skipUnlit(distance: number, unlit: [number, number][]): number {
  let along = distance;
  // A light right at the start of a gap stays before it, unless there's nothing before
  for (const [from, to] of [...unlit].sort((a, b) => a[0] - b[0])) {
    if (along > from + 1e-9 || from < 1e-9) along += to - from;
  }
  return along;
}

/**
 * Place lights at equal distances along a wire. An open one has a light at each
 * end. On a closed one, the last light is a gap away from the first.
 */
export function placeLights(wire: Wire, count: number): Vector3[] {
  const { points, closed, unlit = [] } = wire;
  const along = distances(points);
  const gap = wireLength(wire) / Math.max(1, closed ? count : count - 1);

  let next = 1;
  return Array.from({ length: count }, (_, i) => {
    const distance = skipUnlit(i * gap, unlit);
    while (next < points.length - 1 && along[next] < distance) next++;
    const step = along[next] - along[next - 1];
    const t = step > 0 ? Math.min(1, (distance - along[next - 1]) / step) : 0;
    return points[next - 1].clone().lerp(points[next], t);
  });
}

/** The distance between lights, or `undefined` if there's only one */
export function spacing(length: number, closed: boolean, count: number): number | undefined {
  return count > 1 ? length / (closed ? count : count - 1) : undefined;
}

/** The number of lights that comes closest to a spacing */
export function countForSpacing(length: number, closed: boolean, gap: number): number {
  return Math.max(1, Math.round(length / gap) + (closed ? 0 : 1));
}

/**
 * Split lights between strands in proportion to their length. Every strand gets
 * at least one, and they always add up to `total`, unless there are more strands
 * than lights.
 */
export function shareOut(total: number, lengths: number[]): number[] {
  const length = sum(lengths);
  const fair = lengths.map((l) => (length > 0 ? l / length : 1 / lengths.length) * total);

  // Everything gets one, and the rest are shared by how many more each should have
  const spare = Math.max(0, total - lengths.length);
  const more = fair.map((f) => Math.max(0, f - 1));
  const shares = more.map((m) => (spare > 0 ? (m / sum(more)) * spare : 0));
  const counts = shares.map((s) => 1 + Math.floor(s));

  // Rounding down leaves some over. They go to whichever lost the most by it.
  const left = spare + lengths.length - sum(counts);
  shares
    .map((s, i) => ({ i, lost: s - Math.floor(s) }))
    .sort((a, b) => b.lost - a.lost)
    .slice(0, left)
    .forEach(({ i }) => counts[i]++);
  return counts;
}
