<script lang="ts">
  import type { Group, PerspectiveCamera } from "three";
  import type { OrbitControls as ThreeOrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
  import type { Layout, Mesh, Model, Placement } from "#lib/client/index.js";

  import { T, useThrelte } from "@threlte/core";
  import { GLTF, OrbitControls, TransformControls } from "@threlte/extras";
  import { onMount } from "svelte";
  import { Box3, BufferAttribute, BufferGeometry, MathUtils, Sphere, Vector3 } from "three";

  import { indexLayout } from "#lib/layout.js";

  interface Props {
    layout: Layout;
    meshes: Mesh[];
    selectedId: string | undefined;
    mode: "translate" | "rotate";
    snap: boolean;
    onPlace: (id: string, placement: Placement) => void;
  }
  let { layout, meshes, selectedId = $bindable(), mode, snap, onPlace }: Props = $props();

  const { dom, invalidate } = useThrelte();
  const index = $derived(indexLayout(layout));

  let cam: PerspectiveCamera | undefined = $state();
  let orbit: ThreeOrbitControls | undefined = $state();
  const groups: Record<string, Group | undefined> = $state({});
  const selectedGroup = $derived(selectedId ? groups[selectedId] : undefined);

  const SELECTED = "#00ff99";
  const UNSELECTED = "#ffd9a0";
  /** How close to a light a click has to be, in pixels */
  const CLICK_DISTANCE = 14;
  /** How far the pointer can move and still be a click, in pixels */
  const DRAG_DISTANCE = 4;

  // Nodes are only replaced when a model changes shape, so moving a model
  // doesn't upload its lights to the graphics card again
  function geometry(nodes: Model["nodes"]): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(nodes.flat()), 3));
    return g;
  }

  /** Point the camera at a model, or at everything */
  export function focus(id?: string) {
    if (!cam || !orbit) return;
    const nodes = (id ? index.models.get(id)?.nodes : undefined) ?? index.nodes;
    if (nodes.length === 0) return;

    const box = new Box3().setFromPoints(nodes.map((n) => new Vector3(n.x, n.y, n.z)));
    const sphere = box.getBoundingSphere(new Sphere());
    const fov = MathUtils.degToRad(Math.min(cam.fov, cam.fov * cam.aspect));
    const distance = Math.max(0.5, (sphere.radius / Math.sin(fov / 2)) * 0.85);
    const direction = new Vector3(0, 0.25, 1).normalize();

    cam.position.copy(sphere.center).addScaledVector(direction, distance);
    orbit.target.copy(sphere.center);
    orbit.update();
    invalidate();
  }

  onMount(() => focus());

  // The gizmo moves the group directly while it's being dragged. Only the
  // result is recorded, so a drag is one step to undo.
  function placed() {
    if (!selectedId || !selectedGroup) return;
    const { position: p, rotation: r } = selectedGroup;
    onPlace(selectedId, { position: [p.x, p.y, p.z], rotation: [r.x, r.y, r.z] });
  }

  /** The model with a light nearest to a point on the screen */
  function modelAt(clientX: number, clientY: number): string | undefined {
    if (!cam) return undefined;
    const rect = dom.getBoundingClientRect();
    const v = new Vector3();
    let nearest: string | undefined;
    let nearestDistance = CLICK_DISTANCE;

    for (const [id, { nodes }] of index.models) {
      for (const n of nodes) {
        v.set(n.x, n.y, n.z).project(cam);
        if (v.z < -1 || v.z > 1) continue; // outside what the camera can see
        const x = rect.left + ((v.x + 1) / 2) * rect.width;
        const y = rect.top + ((1 - v.y) / 2) * rect.height;
        const distance = Math.hypot(x - clientX, y - clientY);
        if (distance < nearestDistance) {
          nearest = id;
          nearestDistance = distance;
        }
      }
    }
    return nearest;
  }

  let pressed: { x: number; y: number } | undefined;
  let usedGizmo = false;

  onMount(() => {
    const down = (e: PointerEvent) => {
      pressed = e.button === 0 ? { x: e.clientX, y: e.clientY } : undefined;
    };
    const up = (e: PointerEvent) => {
      const start = pressed;
      const gizmo = usedGizmo;
      pressed = undefined;
      usedGizmo = false;
      if (!start || gizmo) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > DRAG_DISTANCE) return;
      selectedId = modelAt(e.clientX, e.clientY);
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
  <OrbitControls bind:ref={orbit} />
</T.PerspectiveCamera>

<T.AmbientLight intensity={3} />
<T.DirectionalLight position={[3, 10, 10]} intensity={1} />

{#each meshes as m (m.name)}
  <GLTF
    url={`/api/mesh/${encodeURIComponent(m.name)}`}
    scale={[m.scale_x, m.scale_y, m.scale_z]}
    position={[m.pos_x, m.pos_y, m.pos_z]}
    rotation={[m.rot_x, m.rot_y, m.rot_z]} />
{/each}

{#each layout.models as model (model.id)}
  {@const nodes = model.nodes}
  <T.Group
    bind:ref={groups[model.id]}
    position={model.placement.position}
    rotation={model.placement.rotation}>
    <T.Points>
      <T is={geometry(nodes)} />
      <T.PointsMaterial
        size={model.id === selectedId ? 0.08 : 0.06}
        color={model.id === selectedId ? SELECTED : UNSELECTED} />
    </T.Points>
  </T.Group>
{/each}

{#if selectedGroup}
  <TransformControls
    object={selectedGroup}
    {mode}
    space={mode === "rotate" ? "local" : "world"}
    translationSnap={snap ? 0.05 : null}
    rotationSnap={snap ? MathUtils.degToRad(15) : null}
    onmouseDown={() => {
      usedGizmo = true;
    }}
    onmouseUp={placed} />
{/if}
