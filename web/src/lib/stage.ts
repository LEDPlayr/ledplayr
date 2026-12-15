/**
 * The colours drawn on the stage: the dark backdrop behind the lights, in 3D, on the
 * drawing editor's paper, and in the legends that explain them. The stage is dark in
 * every theme, so these don't follow the daisyUI theme. They're CSS colours, so three.js
 * materials, SVG and `style=` all take them as they are.
 *
 * Named here once, so a legend always matches what it explains.
 */
export const STAGE = {
  /** The model or submodel being worked on, and the display's selection box */
  selected: "#00ff99",
  /** A model's lights in the layout, when it isn't selected: a warm white */
  unselected: "#ffd9a0",
  /** In the group being edited, and the handles for reshaping and tracing */
  member: "#38bdf8",
  /** The model being placed, before it's dropped */
  ghost: "#e879f9",
  /** The wiring order: the first light, fading to the last */
  first: "#3b82f6",
  last: "#facc15",
  /** Lines, pointed-at lights and hovered handles */
  bright: "#ffffff",
  /** The numbers on the drawing editor's lights */
  ink: "#000000",
  /** Submodels: lights in another submodel, pointed at in the list, and in none */
  other: "#ffc400",
  pointedAt: "#89c4ff",
  none: "#bcbcbc",
} as const;
