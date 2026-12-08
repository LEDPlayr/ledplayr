import type { Wire } from "#lib/shapes/wire.js";

import { Vector3 } from "three";

/** Lights in rows and columns, on one or more panels. See `docs/Layout.md`. */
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

/** The wire for each row or column, in data order */
export function gridWires(grid: Grid): Wire[] {
  const { columns, rows, panelsAcross, width, height, vertical, alternate } = grid;
  const { across, down } = gridSize(grid);
  const strandsPerPanel = vertical ? columns : rows;
  const last = (vertical ? rows : columns) - 1;

  return gridCounts(grid).map((_, i) => {
    const panel = Math.floor(i / strandsPerPanel);
    const strand = i % strandsPerPanel;
    const panelRow = Math.floor(panel / panelsAcross);
    const turned = grid.alternatePanels && panelRow % 2 === 1;
    const panelColumn = turned
      ? panelsAcross - 1 - (panel % panelsAcross)
      : panel % panelsAcross;

    // Counted from the corner it starts in
    const at = (light: number) => {
      let [column, row] = vertical ? [strand, light] : [light, strand];
      if (turned) [column, row] = [columns - 1 - column, rows - 1 - row];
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
