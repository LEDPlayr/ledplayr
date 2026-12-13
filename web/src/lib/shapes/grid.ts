import type { Wire } from "#lib/shapes/wire.js";

import { Vector3 } from "three";

export const CORNERS = ["top left", "top right", "bottom left", "bottom right"] as const;
export type Corner = (typeof CORNERS)[number];

/** Lights in rows and columns, on one or more panels. See `docs/internals/Layout.md`. */
export interface Grid {
  type: "grid";
  /** The lights on each panel */
  columns: number;
  rows: number;
  panelsAcross: number;
  panelsDown: number;
  /** From the first light to the last across every panel, in metres */
  width: number;
  height: number;
  /** Run in columns instead of rows */
  vertical: boolean;
  fromTop: boolean;
  fromRight: boolean;
  /** Run every other row or column the opposite way */
  alternate: boolean;
  /** Run every other row of panels the opposite way, with its panels upside down.
   * This is the usual way to keep the wires between them short. */
  alternatePanels: boolean;
  /** The corner each panel starts in, in data order, if they don't follow the pattern
   * above. Any that are missing do. */
  panelCorners?: Corner[];
}

export function gridSize(grid: Grid) {
  return { across: grid.columns * grid.panelsAcross, down: grid.rows * grid.panelsDown };
}

/** The lights in each row, or in each column if it runs in those */
export function gridCounts(grid: Grid): number[] {
  const [strands, lights] = grid.vertical
    ? [grid.columns, grid.rows]
    : [grid.rows, grid.columns];
  const panels = grid.panelsAcross * grid.panelsDown;
  return Array<number>(strands * panels).fill(lights);
}

export function cornerOf({ fromTop, fromRight }: Pick<Grid, "fromTop" | "fromRight">): Corner {
  return `${fromTop ? "top" : "bottom"} ${fromRight ? "right" : "left"}`;
}

export function fromCorner(corner: Corner): Pick<Grid, "fromTop" | "fromRight"> {
  return { fromTop: corner.startsWith("top"), fromRight: corner.endsWith("right") };
}

/** Whether a panel is in a row that runs the opposite way */
function isTurned(grid: Grid, panel: number): boolean {
  return grid.alternatePanels && Math.floor(panel / grid.panelsAcross) % 2 === 1;
}

/** The corners panels start in if none are set individually */
export function patternCorners(grid: Grid): Corner[] {
  return Array.from({ length: grid.panelsAcross * grid.panelsDown }, (_, panel) => {
    const turned = isTurned(grid, panel);
    return cornerOf({
      fromTop: grid.fromTop !== turned,
      fromRight: grid.fromRight !== turned,
    });
  });
}

/** The corner each panel starts in, in data order */
export function panelCorners(grid: Grid): Corner[] {
  return patternCorners(grid).map((corner, i) => grid.panelCorners?.[i] ?? corner);
}

/** The wire for each row or column, in data order */
export function gridWires(grid: Grid): Wire[] {
  const { columns, rows, panelsAcross, width, height, vertical, alternate } = grid;
  const { across, down } = gridSize(grid);
  const strandsPerPanel = vertical ? columns : rows;
  const corners = panelCorners(grid).map(fromCorner);
  const last = (vertical ? rows : columns) - 1;

  return gridCounts(grid).map((_, i) => {
    const panel = Math.floor(i / strandsPerPanel);
    const strand = i % strandsPerPanel;
    const panelRow = Math.floor(panel / panelsAcross);
    const start = corners[panel];
    const panelColumn = isTurned(grid, panel)
      ? panelsAcross - 1 - (panel % panelsAcross)
      : panel % panelsAcross;

    // Counted from the corner it starts in
    const at = (light: number) => {
      let [column, row] = vertical ? [strand, light] : [light, strand];
      if (start.fromRight !== grid.fromRight) column = columns - 1 - column;
      if (start.fromTop !== grid.fromTop) row = rows - 1 - row;
      const x = ((panelColumn * columns + column) / Math.max(1, across - 1)) * width;
      const y = ((panelRow * rows + row) / Math.max(1, down - 1)) * height;
      return new Vector3(
        grid.fromRight ? width / 2 - x : x - width / 2,
        grid.fromTop ? height - y : y,
        0,
      );
    };
    const ends = [at(0), at(last)];
    return { points: alternate && strand % 2 === 1 ? ends.reverse() : ends, closed: false };
  });
}
