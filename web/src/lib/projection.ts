import type { Scene } from "#lib/client/index.js";
import type { DisplayNode } from "#lib/layout.js";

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

function cameraPoints(scene: Scene, nodes: DisplayNode[]) {
  const camera = new PerspectiveCamera();
  camera.position.set(scene.cam_pos_x, scene.cam_pos_y, scene.cam_pos_z);
  camera.rotation.set(scene.cam_rot_x, scene.cam_rot_y, scene.cam_rot_z);
  camera.zoom = scene.cam_zoom;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return nodes.map((n) => new Vector3(n.x, n.y, n.z).project(camera));
}

function projectViaCamera(scene: Scene, nodes: DisplayNode[]): UV[] {
  const ndc = cameraPoints(scene, nodes);
  const us = normalize(ndc.map((p) => p.x));
  const vs = normalize(ndc.map((p) => p.y));

  return us.map((u, i) => ({ u, v: vs[i] }));
}

/** A genuine bird's-eye view: `y` is the vertical/"up" axis in this scene
 * (see `VirtualDisplay.svelte`'s `default` camera, standard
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
export function projectNodes(
  scene: Scene | null,
  nodes: DisplayNode[],
  straightOn = false,
): UV[] {
  return projectShape(scene, nodes, straightOn).uv;
}

/** Where each light is across the view, and how wide the lights are for their height */
export interface Projected {
  uv: UV[];
  aspect: number;
}

const range = (values: number[]) => Math.max(...values) - Math.min(...values);
const aspectOf = (across: number[], up: number[]) => {
  const height = range(up);
  return height > 0 && range(across) > 0 ? range(across) / height : 1;
};

/** Like `projectNodes`, with the shape of the lights. `straightOn` looks at the flat
 * surface the lights are closest to from in front, with up kept up. */
export function projectShape(
  scene: Scene | null,
  nodes: DisplayNode[],
  straightOn = false,
): Projected {
  if (nodes.length === 0) return { uv: [], aspect: 1 };
  if (straightOn) return projectStraightOn(nodes);
  if (scene) {
    const ndc = cameraPoints(scene, nodes);
    return {
      uv: projectViaCamera(scene, nodes),
      aspect: aspectOf(
        ndc.map((p) => p.x),
        ndc.map((p) => p.y),
      ),
    };
  }
  return {
    uv: projectTopDown(nodes),
    aspect: aspectOf(
      nodes.map((n) => n.x),
      nodes.map((n) => n.z),
    ),
  };
}

type Vec = [number, number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec): Vec => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** The direction the lights spread least in: square to the surface they're closest to */
export function flattestAxis(points: Vec[]): Vec {
  const n = points.length;
  const mean = [0, 1, 2].map((k) => points.reduce((a, p) => a + p[k], 0) / n);
  const m = [0, 1, 2].map((i) =>
    [0, 1, 2].map((j) => points.reduce((a, p) => a + (p[i] - mean[i]) * (p[j] - mean[j]), 0)),
  );
  // Jacobi rotations, until the covariance is diagonal
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ]) {
      off += Math.abs(m[p][q]);
      if (Math.abs(m[p][q]) < 1e-15) continue;
      const theta = (m[q][q] - m[p][p]) / (2 * m[p][q]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) {
        const mkp = m[k][p];
        const mkq = m[k][q];
        m[k][p] = c * mkp - s * mkq;
        m[k][q] = s * mkp + c * mkq;
      }
      for (let k = 0; k < 3; k++) {
        const mpk = m[p][k];
        const mqk = m[q][k];
        m[p][k] = c * mpk - s * mqk;
        m[q][k] = s * mpk + c * mqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k][p];
        const vkq = v[k][q];
        v[k][p] = c * vkp - s * vkq;
        v[k][q] = s * vkp + c * vkq;
      }
    }
    if (off < 1e-12) break;
  }
  const least = [0, 1, 2].reduce((a, b) => (m[b][b] < m[a][a] ? b : a));
  return unit([v[0][least], v[1][least], v[2][least]]);
}

function projectStraightOn(nodes: DisplayNode[]): Projected {
  const points: Vec[] = nodes.map((n) => [n.x, n.y, n.z]);
  let normal = flattestAxis(points);
  // Seen from the front of the house, which faces +z, or from +x for a side wall
  if (normal[2] < -1e-6 || (Math.abs(normal[2]) <= 1e-6 && normal[0] < 0))
    normal = [-normal[0], -normal[1], -normal[2]];
  // Across is level, and up is as near to up as the surface allows. Lights flat on the
  // ground are seen from above, with the front at the bottom.
  const flat = Math.abs(normal[1]) > 0.99;
  const across = flat ? ([1, 0, 0] as Vec) : unit(cross([0, 1, 0], normal));
  const up = flat ? ([0, 0, -1] as Vec) : unit(cross(normal, across));
  const us = points.map((p) => dot(p, across));
  const vs = points.map((p) => dot(p, up));
  const nu = normalize(us);
  const nv = normalize(vs);
  return { uv: nu.map((u, i) => ({ u, v: nv[i] })), aspect: aspectOf(us, vs) };
}
