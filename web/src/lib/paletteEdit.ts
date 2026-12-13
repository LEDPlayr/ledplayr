/**
 * Changes made to a palette in the palette editor. Stops stay in the order they are
 * along the gradient: a stop can't be dragged past its neighbours, and colours are
 * reordered by swapping them instead.
 */
import type { PaletteStop } from "#lib/effects2d.js";

import { paletteLookup } from "#lib/effects2d.js";

type Stop = Required<PaletteStop>;

/** Where the stop at `index` can go: no further than the stops either side of it */
export function clampPosition(stops: Stop[], index: number, position: number): number {
  const lower = stops[index - 1]?.position ?? 0;
  const upper = stops[index + 1]?.position ?? 1;
  return Math.max(lower, Math.min(upper, position));
}

export function setPosition(stops: Stop[], index: number, position: number): Stop[] {
  const clamped = clampPosition(stops, index, position);
  return stops.map((s, i) => (i === index ? { ...s, position: clamped } : s));
}

/** The colours of two stops swapped, with the stops where they were */
export function swapColors(stops: Stop[], a: number, b: number): Stop[] {
  if (!stops[a] || !stops[b]) return stops;
  return stops.map((s, i) =>
    i === a ? { ...s, color: stops[b].color } : i === b ? { ...s, color: stops[a].color } : s,
  );
}

/** The stops spread evenly from 0 to 1, in the same order */
export function spaceEvenly(stops: Stop[]): Stop[] {
  if (stops.length < 2) return stops.map((s) => ({ ...s, position: 0 }));
  return stops.map((s, i) => ({ ...s, position: i / (stops.length - 1) }));
}

/**
 * A new stop half way across the widest gap, in the colour the gradient already is
 * there, so adding it changes nothing until it's changed
 */
export function addStop(stops: Stop[]): Stop[] {
  if (stops.length === 0) return [{ color: { r: 255, g: 255, b: 255 }, position: 0 }];

  // The gaps before the first stop and after the last count too
  const edges = [0, ...stops.map((s) => s.position), 1];
  let widest = 0;
  for (let i = 1; i < edges.length - 1; i++) {
    if (edges[i + 1] - edges[i] > edges[widest + 1] - edges[widest]) widest = i;
  }
  const position = (edges[widest] + edges[widest + 1]) / 2;
  const { r, g, b } = paletteLookup(stops, position);
  const color = { r: Math.round(r), g: Math.round(g), b: Math.round(b) };
  const at = widest; // after `widest` stops
  return [...stops.slice(0, at), { color, position }, ...stops.slice(at)];
}

/** A CSS gradient for the palette */
export function paletteCss(stops: Stop[]): string {
  if (stops.length === 0) return "transparent";
  const parts = stops.map(
    ({ color: { r, g, b }, position }) => `rgb(${r} ${g} ${b}) ${position * 100}%`,
  );
  return `linear-gradient(to right, ${parts.join(", ")})`;
}
