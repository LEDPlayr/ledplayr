<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Group, PerspectiveCamera } from "three";
  import type { OrbitControls as ThreeOrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
  import type { Mesh } from "#lib/client/index.js";
  import type { Gamma } from "#lib/houseColours.js";
  import type { DisplayNode } from "#lib/layout.js";
  import type { CamPos } from "#lib/types.js";

  import { T, useThrelte } from "@threlte/core";
  import { GLTF, OrbitControls } from "@threlte/extras";
  import { onMount } from "svelte";
  import {
    Box3,
    Color,
    DoubleSide,
    FloatType,
    MathUtils,
    Raycaster,
    ShaderMaterial,
    Sphere,
    Vector3,
    Vector4,
    WebGLRenderTarget,
  } from "three";

  import { dracoLoader } from "#lib/draco.js";
  import { useGamma } from "#lib/houseColours.js";
  import { meshVersion } from "#lib/stores.js";

  /**
   * What every 3D view has in common: the camera and its controls, lighting,
   * the house, and clicking on lights. Goes inside a `<Canvas>`, with whatever
   * the view itself draws as children.
   */
  interface Props {
    /** The lights being shown. The camera starts where it can see them all. */
    nodes: DisplayNode[];
    meshes?: Mesh[];
    /** Brightness of the house, from 0 to 10 */
    light?: number;
    /** Whether dragging moves the camera */
    orbit?: boolean;
    /** Called when the view is clicked, with the light that was clicked on and where
     * on the page */
    onPick?: (node: DisplayNode | undefined, at: { x: number; y: number }) => void;
    children?: Snippet;
  }
  const { nodes, meshes = [], light = 3, orbit = true, onPick, children }: Props = $props();

  const { dom, invalidate, renderer, scene } = useThrelte();

  /** Each house's gamma, kept so a change shows without loading the house again */
  // Read by the shader, not by Svelte, so it doesn't need to be reactive
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const gammas = new Map<string, Gamma>();
  const gammaOf = (name: string) => {
    let gamma = gammas.get(name);
    if (!gamma) gammas.set(name, (gamma = { value: 1 }));
    return gamma;
  };
  $effect(() => {
    for (const m of meshes) gammaOf(m.name).value = m.gamma;
    invalidate();
  });
  let cam: PerspectiveCamera | undefined = $state();
  let controls: ThreeOrbitControls | undefined = $state();
  let house: Group | undefined = $state();

  /** How close to a light a click has to be, in pixels */
  const CLICK_DISTANCE = 14;
  /** How far the pointer can move and still be a click, in pixels */
  const DRAG_DISTANCE = 4;

  // Lights can arrive after the view does. Once the camera has been put
  // somewhere, leave it there.
  let placed = false;
  $effect(() => {
    if (!placed && cam && controls && nodes.length > 0) focus();
  });

  /** Point the camera at some of the lights, or all of them */
  export function focus(target: DisplayNode[] = nodes) {
    if (!cam || !controls || target.length === 0) return;

    const box = new Box3().setFromPoints(target.map((n) => new Vector3(n.x, n.y, n.z)));
    const sphere = box.getBoundingSphere(new Sphere());
    const fov = MathUtils.degToRad(Math.min(cam.fov, cam.fov * cam.aspect));
    const distance = Math.max(0.5, (sphere.radius / Math.sin(fov / 2)) * 1.05);
    const direction = new Vector3(0, 0.25, 1).normalize();

    cam.zoom = 1;
    cam.updateProjectionMatrix();
    cam.position.copy(sphere.center).addScaledVector(direction, distance);
    controls.target.copy(sphere.center);
    controls.update();
    placed = true;
    invalidate();
  }

  /** Somewhere in the middle of the view for something new, in front of the house
   * by at least `clearance` */
  export function emptySpot(clearance: number): Vector3 {
    if (!cam || !controls) return new Vector3();
    const direction = controls.target.clone().sub(cam.position);
    const distance = direction.length();
    const raycaster = new Raycaster(
      cam.position,
      direction.normalize(),
      0,
      distance + clearance,
    );
    const hit = house && raycaster.intersectObject(house).at(0);
    const free = hit ? Math.max(hit.distance - clearance, distance / 4) : distance;
    return cam.position.clone().addScaledVector(direction, Math.min(distance, free));
  }

  export function getCamera(): CamPos | undefined {
    if (!cam || !controls) return undefined;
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

  export function restoreCamera(pos: CamPos) {
    if (!cam || !controls) return;
    cam.position.set(pos.cam_pos_x, pos.cam_pos_y, pos.cam_pos_z);
    cam.rotation.set(pos.cam_rot_x, pos.cam_rot_y, pos.cam_rot_z);
    cam.zoom = pos.cam_zoom;
    cam.updateProjectionMatrix();
    controls.target.set(pos.ctrl_x, pos.ctrl_y, pos.ctrl_z);
    placed = true;
    invalidate();
  }

  /** Where a light is on the page, or `undefined` if it's out of view */
  export function toScreen(node: DisplayNode): { x: number; y: number } | undefined {
    if (!cam) return undefined;
    const v = new Vector3(node.x, node.y, node.z).project(cam);
    if (v.z < -1 || v.z > 1) return undefined;
    const rect = dom.getBoundingClientRect();
    return {
      x: rect.left + ((v.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - v.y) / 2) * rect.height,
    };
  }

  /** Only the house is drawn on this layer, to find where it is */
  const HOUSE_LAYER = 1;
  /** Draws the position of the house, or which way it faces, as colours */
  const surfaceMaterial = new ShaderMaterial({
    uniforms: { facing: { value: false } },
    vertexShader: `
      varying vec3 world;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        world = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform bool facing;
      varying vec3 world;
      void main() {
        vec3 normal = normalize(cross(dFdx(world), dFdy(world)));
        gl_FragColor = vec4(facing ? normal : world, 1.0);
      }`,
    side: DoubleSide,
  });
  const pixel = new WebGLRenderTarget(1, 1, { type: FloatType });

  /** Draw the house into the one pixel under a point on the page */
  function readHouse(view: PerspectiveCamera, facing: boolean): Vector4 {
    const before = {
      target: renderer.getRenderTarget(),
      color: renderer.getClearColor(new Color()),
      alpha: renderer.getClearAlpha(),
      override: scene.overrideMaterial,
      background: scene.background,
    };
    surfaceMaterial.uniforms.facing.value = facing;
    scene.overrideMaterial = surfaceMaterial;
    scene.background = null;
    renderer.setRenderTarget(pixel);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, view);
    const value = new Float32Array(4);
    renderer.readRenderTargetPixels(pixel, 0, 0, 1, 1, value);

    renderer.setRenderTarget(before.target);
    renderer.setClearColor(before.color, before.alpha);
    scene.overrideMaterial = before.override;
    scene.background = before.background;
    return new Vector4(...value);
  }

  /**
   * Where the house is under a point on the page, a little way out from its surface
   * so that lights there aren't hidden in it. `undefined` if it isn't there. The
   * graphics card does this, as scans are too big to search quickly.
   */
  export function surfaceAt(x: number, y: number, standOff: number): Vector3 | undefined {
    if (!cam || !house || meshes.length === 0) return undefined;
    // Meshes arrive whenever they've loaded
    house.traverse((o) => o.layers.enable(HOUSE_LAYER));
    const rect = dom.getBoundingClientRect();
    const view = cam.clone();
    view.layers.set(HOUSE_LAYER);
    view.setViewOffset(rect.width, rect.height, x - rect.left, y - rect.top, 1, 1);

    const position = readHouse(view, false);
    if (position.w === 0) return undefined;
    const point = new Vector3(position.x, position.y, position.z);
    const normal = new Vector3().copy(readHouse(view, true));
    // Towards the camera, whichever way the scan's faces point
    if (normal.dot(point.clone().sub(cam.position)) > 0) normal.negate();
    return point.addScaledVector(normal.normalize(), standOff);
  }

  function nodeAt(clientX: number, clientY: number): DisplayNode | undefined {
    let nearest: DisplayNode | undefined;
    let nearestDistance = CLICK_DISTANCE;
    for (const node of nodes) {
      const p = toScreen(node);
      const distance = p ? Math.hypot(p.x - clientX, p.y - clientY) : Infinity;
      if (distance < nearestDistance) {
        nearest = node;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  onMount(() => {
    let pressed: { x: number; y: number } | undefined;
    const down = (e: PointerEvent) => {
      pressed = e.button === 0 ? { x: e.clientX, y: e.clientY } : undefined;
    };
    const up = (e: PointerEvent) => {
      const start = pressed;
      pressed = undefined;
      if (!start || !onPick) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > DRAG_DISTANCE) return;
      onPick(nodeAt(e.clientX, e.clientY), { x: e.clientX, y: e.clientY });
    };

    dom.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    return () => {
      dom.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
    };
  });
</script>

<T.PerspectiveCamera makeDefault bind:ref={cam} near={0.05} far={500}>
  <OrbitControls bind:ref={controls} enabled={orbit} />
</T.PerspectiveCamera>

<T.AmbientLight intensity={light} />
<T.DirectionalLight position={[3, 10, 10]} intensity={light / 3} />

<T.Group bind:ref={house}>
  {#each meshes as m (m.name)}
    <GLTF
      url={`/api/mesh/${encodeURIComponent(m.name)}?v=${$meshVersion}`}
      scale={[m.scale_x, m.scale_y, m.scale_z]}
      position={[m.pos_x, m.pos_y, m.pos_z]}
      rotation={[m.rot_x, m.rot_y, m.rot_z]}
      dracoLoader={dracoLoader()}
      onload={(gltf) => useGamma(gltf.scene, gammaOf(m.name))} />
  {/each}
</T.Group>

{@render children?.()}
