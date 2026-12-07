<script lang="ts">
  import type { PerspectiveCamera } from "three";
  import type { Mesh } from "#lib/client/index.js";
  import type { DisplayNode } from "#lib/layout.js";
  import type { CamPos } from "#lib/types.js";

  import { T, useThrelte } from "@threlte/core";
  import { GLTF, OrbitControls } from "@threlte/extras";
  import { BufferGeometry, MOUSE } from "three";
  import { OrbitControls as ThreeOrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

  interface Props {
    /** Every light in the show, in the same order as `colors` */
    nodes: DisplayNode[];
    colors: { r: number; g: number; b: number }[];
    light: number;
    meshes: Mesh[];
  }
  const { nodes, colors, light, meshes }: Props = $props();
  let cam: PerspectiveCamera | undefined = $state();
  let controls: ThreeOrbitControls | undefined = $state();
  const { invalidate } = useThrelte();

  let points: Float32Array = $derived(new Float32Array(nodes.flatMap((n) => [n.x, n.y, n.z])));

  // Lights that are off are drawn dimly, so the layout can still be seen. This
  // is only for display: the real lights are off.
  const UNLIT = 25;

  let flatColors: Float32Array = $derived(
    new Float32Array(
      colors.flatMap((c) =>
        Math.max(c.r, c.g, c.b) < UNLIT
          ? [UNLIT / 255, UNLIT / 255, UNLIT / 255]
          : [c.r / 255, c.g / 255, c.b / 255],
      ),
    ),
  );

  export function getCamera(): CamPos | undefined {
    if (cam && controls) {
      return {
        cam_pos_x: cam.position.x,
        cam_pos_y: cam.position.y,
        cam_pos_z: cam.position.z,
        cam_rot_x: cam.rotation.x,
        cam_rot_y: cam.rotation.y,
        cam_rot_z: cam.rotation.z,
        cam_zoom: cam.zoom,
        ctrl_x: controls.target.x,
        ctrl_y: controls.target.y,
        ctrl_z: controls.target.z,
      };
    }
  }

  export function restoreCamera(pos: CamPos) {
    if (cam && controls) {
      cam.position.x = pos.cam_pos_x;
      cam.position.y = pos.cam_pos_y;
      cam.position.z = pos.cam_pos_z;
      cam.rotation.x = pos.cam_rot_x;
      cam.rotation.y = pos.cam_rot_y;
      cam.rotation.z = pos.cam_rot_z;
      cam.zoom = pos.cam_zoom;
      controls.target.x = pos.ctrl_x;
      controls.target.y = pos.ctrl_y;
      controls.target.z = pos.ctrl_z;

      invalidate();
    }
  }
</script>

<T.PerspectiveCamera makeDefault position={[1.5, 0.75, 1.5]} lookAt.y={0.075} bind:ref={cam}>
  <OrbitControls
    bind:ref={controls}
    mouseButtons={{ LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.PAN, RIGHT: MOUSE.DOLLY }} />
</T.PerspectiveCamera>

<T.AmbientLight intensity={light} />

<T.Points>
  <T.BufferGeometry>
    <T.BufferAttribute
      args={[points, 3]}
      attach={({ parent, ref }) => {
        (parent as BufferGeometry).setAttribute("position", ref);
        return () => {};
      }} />
    <T.BufferAttribute
      args={[flatColors, 3]}
      attach={({ parent, ref }) => {
        (parent as BufferGeometry).setAttribute("color", ref);
        return () => {};
      }} />
  </T.BufferGeometry>
  <T.PointsMaterial size={0.075} vertexColors />
</T.Points>

{#each meshes as m (m.name)}
  <GLTF
    url={`/api/mesh/${m.name}`}
    scale={[m.scale_x, m.scale_y, m.scale_z]}
    position={[m.pos_x, m.pos_y, m.pos_z]}
    rotation={[m.rot_x, m.rot_y, m.rot_z]} />
{/each}
