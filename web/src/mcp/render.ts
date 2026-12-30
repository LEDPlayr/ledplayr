/** Draws a show as images, to see what it looks like without the web app */
import type { Color, Scene } from "#lib/client/index.js";
import type { DisplayNode, LayoutIndex } from "#lib/layout.js";

import { PerspectiveCamera, Vector3 } from "three";

import { Canvas } from "./png.js";

const GAP = 8;
const CELL = { width: 480, height: 300 };
const GREY = [40, 40, 46] as const;
const UNLIT = [24, 24, 28] as const;

/** Where each light is in a cell, keeping the shape of the show */
function placeLights(nodes: DisplayNode[], scene?: Scene): { x: number; y: number }[] {
  let points = nodes.map(({ x, y }) => ({ x, y, seen: true }));
  if (scene) {
    const camera = new PerspectiveCamera(50, CELL.width / CELL.height, 0.01, 10000);
    camera.position.set(scene.cam_pos_x, scene.cam_pos_y, scene.cam_pos_z);
    camera.rotation.set(scene.cam_rot_x, scene.cam_rot_y, scene.cam_rot_z);
    camera.zoom = scene.cam_zoom;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    points = nodes.map((n) => {
      const p = new Vector3(n.x, n.y, n.z).project(camera);
      return { x: (p.x * CELL.width) / CELL.height, y: p.y, seen: p.z < 1 };
    });
  }
  const shown = points.filter((p) => p.seen);
  const range = (values: number[]) => {
    const min = values.reduce((a, b) => Math.min(a, b), Infinity);
    const max = values.reduce((a, b) => Math.max(a, b), -Infinity);
    return { middle: (min + max) / 2, size: max - min };
  };
  const across = range(shown.map((p) => p.x));
  const up = range(shown.map((p) => p.y));
  const margin = 16;
  const scale = Math.min(
    (CELL.width - 2 * margin) / Math.max(across.size, 0.01),
    (CELL.height - 2 * margin) / Math.max(up.size, 0.01),
  );
  return points.map((p) =>
    p.seen
      ? {
          x: Math.round(CELL.width / 2 + (p.x - across.middle) * scale),
          y: Math.round(CELL.height / 2 - (p.y - up.middle) * scale),
        }
      : { x: -100, y: -100 },
  );
}

/** Frames side by side, in rows of up to three, seen from the front or by a camera */
export function drawFrames(index: LayoutIndex, frames: Color[][], scene?: Scene): Canvas {
  const columns = Math.min(3, frames.length);
  const rows = Math.ceil(frames.length / columns);
  const canvas = new Canvas(
    columns * CELL.width + (columns - 1) * GAP,
    rows * CELL.height + (rows - 1) * GAP,
  );
  canvas.fill(0, 0, canvas.width, canvas.height, ...GREY);
  const places = placeLights(index.nodes, scene);
  frames.forEach((colors, n) => {
    const left = (n % columns) * (CELL.width + GAP);
    const top = Math.floor(n / columns) * (CELL.height + GAP);
    canvas.fill(left, top, CELL.width, CELL.height, 0, 0, 0);
    // Lights are just visible when they're off, to show what's not being used. They're
    // drawn first, and don't get brighter where they overlap, so they don't look lit.
    for (const { x, y } of places) {
      if (x < 1 || y < 1) continue;
      canvas.fill(left + x - 1, top + y - 1, 3, 3, ...UNLIT);
    }
    colors.forEach(({ r, g, b }, i) => {
      if (r + g + b < 1) return;
      const { x, y } = places[i];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const [px, py] = [x + dx, y + dy];
          if (px < 0 || py < 0 || px >= CELL.width || py >= CELL.height) continue;
          const glow = [1, 0.7, 0.35, 0.15][Math.abs(dx) + Math.abs(dy)] ?? 0;
          canvas.add(left + px, top + py, r * glow, g * glow, b * glow);
        }
      }
    });
  });
  return canvas;
}

/**
 * Time from left to right, with a band for each model, whose lights go from its first at
 * the top to its last at the bottom. White ticks along the top are beats.
 */
export function drawTimeline(
  index: LayoutIndex,
  columns: Iterable<Color[]>,
  { count, ticks }: { count: number; ticks: number[] },
): Canvas {
  const models = [...index.models.values()].filter((m) => m.nodes.length > 0);
  const band = Math.max(3, Math.min(40, Math.floor(900 / Math.max(1, models.length)) - 2));
  const wide = Math.max(1, Math.floor(1200 / count));
  const TOP = 10;
  const canvas = new Canvas(count * wide, TOP + models.length * (band + 2));
  canvas.fill(0, 0, canvas.width, canvas.height, ...GREY);
  let column = 0;
  for (const colors of columns) {
    models.forEach(({ start, nodes }, m) => {
      for (let row = 0; row < band; row++) {
        // The brightest of the lights in each pixel, so a single one still shows
        const first = Math.floor((row * nodes.length) / band);
        const last = Math.max(first + 1, Math.floor(((row + 1) * nodes.length) / band));
        let best: Color = { r: 0, g: 0, b: 0 };
        for (let i = first; i < last; i++) {
          const c = colors[start + i];
          if (c.r + c.g + c.b > best.r + best.g + best.b) best = c;
        }
        const y = TOP + m * (band + 2) + row;
        canvas.fill(column * wide, y, wide, 1, best.r, best.g, best.b);
      }
    });
    column++;
  }
  for (const tick of ticks) {
    canvas.fill(Math.floor(tick * canvas.width), 0, 1, TOP - 3, 255, 255, 255);
  }
  return canvas;
}
