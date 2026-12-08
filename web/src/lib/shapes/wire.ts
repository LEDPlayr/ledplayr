import type { Vector3 } from "three";

/**
 * One length of wire, as points close enough together to follow its curves.
 * A closed one joins back up, and starts and ends with the same point.
 */
export interface Wire {
  points: Vector3[];
  closed: boolean;
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** How far along the wire each point is */
export function distances(points: Vector3[]): number[] {
  let total = 0;
  return points.map((p, i) => (total += i > 0 ? p.distanceTo(points[i - 1]) : 0));
}

export function wireLength({ points }: Wire): number {
  return distances(points).at(-1) ?? 0;
}

/**
 * Place lights at equal distances along a wire. An open one has a light at each
 * end. On a closed one, the last light is a gap away from the first.
 */
export function placeLights({ points, closed }: Wire, count: number): Vector3[] {
  const along = distances(points);
  const gap = (along.at(-1) ?? 0) / Math.max(1, closed ? count : count - 1);

  let next = 1;
  return Array.from({ length: count }, (_, i) => {
    const distance = i * gap;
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
