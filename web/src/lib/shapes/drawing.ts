/** A column from the left, a row from the bottom, and a layer from the front. The
 * paper has no edges, so any of them can be negative. */
export type Square = [column: number, row: number, layer: number];

export interface DrawnLight {
  /** Never changes, so submodels can follow a light that's moved or renumbered */
  id: number;
  at: Square;
}

/** Lights drawn on squared paper, in layers. See `docs/internals/Layout.md`. */
export interface Drawing {
  type: "drawing";
  /** The distance between columns, rows and layers, in metres */
  gaps: [number, number, number];
  /** In data order */
  lights: DrawnLight[];
}

type Ids = ReadonlySet<number>;

const key = (at: Square) => at.join();
const nextId = ({ lights }: Drawing) => Math.max(-1, ...lights.map((l) => l.id)) + 1;
const plus = (a: Square, b: Square): Square => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

export function drawingNodes({ lights, gaps }: Drawing): number[][] {
  // Layers go away from the viewer
  return lights.map(({ at: [column, row, layer] }) => [
    column * gaps[0],
    row * gaps[1],
    layer * -gaps[2],
  ]);
}

/** Add lights to squares that don't have one, after a light or at the end */
export function addLights(
  drawing: Drawing,
  squares: Square[],
  after: number | undefined,
): { drawing: Drawing; added: number[] } {
  const taken = new Set(drawing.lights.map((l) => key(l.at)));
  let id = nextId(drawing);
  const added: DrawnLight[] = [];
  for (const at of squares) {
    if (taken.has(key(at))) continue;
    taken.add(key(at));
    added.push({ id: id++, at });
  }
  const index = drawing.lights.findIndex((l) => l.id === after);
  const lights = drawing.lights.toSpliced(
    index < 0 ? drawing.lights.length : index + 1,
    0,
    ...added,
  );
  return { drawing: { ...drawing, lights }, added: added.map((l) => l.id) };
}

export function removeLights(drawing: Drawing, ids: Ids): Drawing {
  return { ...drawing, lights: drawing.lights.filter((l) => !ids.has(l.id)) };
}

/** Swap the order of some lights around. Any others in between stay where they are. */
export function reverseLights(drawing: Drawing, ids: Ids): Drawing {
  const reversed = drawing.lights.filter((l) => ids.has(l.id)).reverse();
  let next = 0;
  const lights = drawing.lights.map((l) => (ids.has(l.id) ? reversed[next++] : l));
  return { ...drawing, lights };
}

/** Move some lights to just after a number in the data order, or to the start for 0 */
export function reorderLights(drawing: Drawing, ids: Ids, after: number): Drawing {
  const moving = drawing.lights.filter((l) => ids.has(l.id));
  const before = drawing.lights.slice(0, after).filter((l) => !ids.has(l.id));
  const rest = drawing.lights.slice(after).filter((l) => !ids.has(l.id));
  return { ...drawing, lights: [...before, ...moving, ...rest] };
}

/** Move some lights to other squares, or `undefined` if there are lights in the way */
export function moveLights(drawing: Drawing, ids: Ids, by: Square): Drawing | undefined {
  const lights = drawing.lights.map((l) => (ids.has(l.id) ? { ...l, at: plus(l.at, by) } : l));
  if (new Set(lights.map((l) => key(l.at))).size < lights.length) return undefined;
  return { ...drawing, lights };
}

/** Copy some lights to the end of the data order, except where there's one already */
export function copyLights(drawing: Drawing, ids: Ids, by: Square) {
  const squares = drawing.lights.filter((l) => ids.has(l.id)).map((l) => plus(l.at, by));
  return addLights(drawing, squares, undefined);
}

/** How many layers to go, forwards (-1) or backwards (1), to find one with room for all
 * of these lights. Copies need room next to the originals as well. */
export function layersToRoom(
  { lights }: Drawing,
  ids: Ids,
  direction: -1 | 1,
  copying: boolean,
): number {
  const taken = new Set(lights.filter((l) => copying || !ids.has(l.id)).map((l) => key(l.at)));
  const moving = lights.filter((l) => ids.has(l.id));
  let layers: number = direction;
  while (moving.some((l) => taken.has(key(plus(l.at, [0, 0, layers]))))) layers += direction;
  return layers;
}

/** Every square on a straight line between two, not including the first */
export function squaresBetween(from: Square, to: Square): Square[] {
  const [across, up] = [to[0] - from[0], to[1] - from[1]];
  const steps = Math.max(Math.abs(across), Math.abs(up));
  return Array.from({ length: steps }, (_, i) => {
    const t = (i + 1) / steps;
    return [from[0] + Math.round(across * t), from[1] + Math.round(up * t), to[2]];
  });
}

/** The first and last column, row and layer that have lights in them */
export function drawingBounds({ lights }: Drawing): { min: Square; max: Square } {
  const bound = (pick: (...values: number[]) => number): Square => [
    pick(...lights.map((l) => l.at[0])),
    pick(...lights.map((l) => l.at[1])),
    pick(...lights.map((l) => l.at[2])),
  ];
  return { min: bound(Math.min), max: bound(Math.max) };
}
