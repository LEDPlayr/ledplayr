import type { Scene } from "#lib/client/index.js";
import type { DisplayNode } from "#lib/displayMap.js";

import { PerspectiveCamera, Vector3 } from "three";

/** Normalized (0-1) 2D coordinate for a node, used to evaluate 2D effects. */
export interface UV {
  u: number;
  v: number;
}

function normalize(values: number[]): number[] {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;

  if (range === 0) {
    return values.map(() => 0.5);
  }

  return values.map((v) => (v - min) / range);
}

function projectViaCamera(scene: Scene, nodes: DisplayNode[]): UV[] {
  const camera = new PerspectiveCamera();
  camera.position.set(scene.cam_pos_x, scene.cam_pos_y, scene.cam_pos_z);
  camera.rotation.set(scene.cam_rot_x, scene.cam_rot_y, scene.cam_rot_z);
  camera.zoom = scene.cam_zoom;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);

  const ndc = nodes.map((n) => new Vector3(n.x, n.y, n.z).project(camera));
  const us = normalize(ndc.map((p) => p.x));
  const vs = normalize(ndc.map((p) => p.y));

  return us.map((u, i) => ({ u, v: vs[i] }));
}

/** A genuine bird's-eye view: `y` is the vertical/"up" axis in this scene
 * (see `VirtualDisplay.svelte`'s `position={[10, 5, 10]}` camera, standard
 * three.js Y-up convention), so looking straight down means collapsing `y`
 * and projecting onto the `x,z` ground plane - not `x,y` (which would be a
 * front-on view, not a top-down one). */
function projectTopDown(nodes: DisplayNode[]): UV[] {
  const us = normalize(nodes.map((n) => n.x));
  const vs = normalize(nodes.map((n) => n.z));

  return us.map((u, i) => ({ u, v: vs[i] }));
}

/**
 * Project a model's node positions down to normalized 2D (u,v) coordinates
 * for use by 2D effects, via a saved camera `Scene`'s perspective. Falls
 * back to a top-down (world X -> u, Z -> v, collapsing the vertical Y axis)
 * projection when no scene is given, e.g. before the user has saved any
 * camera angles.
 */
export function projectNodes(scene: Scene | null, nodes: DisplayNode[]): UV[] {
  if (nodes.length === 0) {
    return [];
  }

  return scene ? projectViaCamera(scene, nodes) : projectTopDown(nodes);
}
