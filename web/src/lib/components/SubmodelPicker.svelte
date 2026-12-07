<script lang="ts">
  import type { PerspectiveCamera } from "three";
  import type { DisplayNode } from "#lib/layout.js";

  import { T, useThrelte } from "@threlte/core";
  import { OrbitControls } from "@threlte/extras";
  import { onMount } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import {
    BufferGeometry,
    Color,
    MOUSE,
    Raycaster,
    Points as ThreePoints,
    Vector2,
    Vector3,
  } from "three";
  import { OrbitControls as ThreeOrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

  /**
   * A 3D point-cloud selector, scoped to one model's own nodes, for building
   * up a `Submodel`'s free-form `nodes` set. Two selection interactions
   * (per the Submodels plan): click a single point to toggle it, or drag a
   * screen-space rectangle to bulk-add everything inside it. A third color
   * distinguishes nodes that already belong to a *different* submodel of
   * this model, since submodels are allowed to overlap.
   */
  interface Props {
    nodes: DisplayNode[];
    selected: Set<number>;
    otherSubmodelNodes: Set<number>;
    /** Controlled from outside (the page's Orbit/Select toggle lives
     * outside the `<Canvas>`, as plain HTML), not internal state. */
    mode: "orbit" | "select";
    /** The in-progress drag-select rectangle, in viewport (`position:
     * fixed`-compatible) coordinates, or `undefined` when not dragging -
     * exposed so the page can render a visual overlay outside the
     * `<Canvas>`'s WebGL context. */
    dragRect?: { x: number; y: number; width: number; height: number };
  }
  let {
    nodes,
    selected = $bindable(),
    otherSubmodelNodes,
    mode,
    dragRect = $bindable(undefined),
  }: Props = $props();

  let cam: PerspectiveCamera | undefined = $state();
  let controls: ThreeOrbitControls | undefined = $state();
  let pointsRef: ThreePoints | undefined = $state();
  const { canvas, invalidate } = useThrelte();

  let points: Float32Array = $derived(new Float32Array(nodes.flatMap((n) => [n.x, n.y, n.z])));

  const UNSELECTED_COLOR = new Color(0.35, 0.35, 0.35);
  const SELECTED_COLOR = new Color(0, 1, 0.6);
  const OTHER_COLOR = new Color(1, 0.55, 0);

  let flatColors: Float32Array = $derived.by(() => {
    const arr = new Float32Array(nodes.length * 3);
    nodes.forEach((n, i) => {
      const c = selected.has(n.node)
        ? SELECTED_COLOR
        : otherSubmodelNodes.has(n.node)
          ? OTHER_COLOR
          : UNSELECTED_COLOR;
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    });
    return arr;
  });

  // Drag state, in raw client (page) pixel coordinates so it lines up
  // directly with PointerEvent.clientX/Y regardless of canvas offset.
  let dragStart: { x: number; y: number } | undefined = $state();
  let dragCurrent: { x: number; y: number } | undefined = $state();
  const DRAG_THRESHOLD_PX = 4;

  function ndcFromEvent(e: PointerEvent): Vector2 {
    const rect = canvas.getBoundingClientRect();
    return new Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
  }

  function updateDragRect() {
    if (!dragStart || !dragCurrent) {
      dragRect = undefined;
      return;
    }
    dragRect = {
      x: Math.min(dragStart.x, dragCurrent.x),
      y: Math.min(dragStart.y, dragCurrent.y),
      width: Math.abs(dragCurrent.x - dragStart.x),
      height: Math.abs(dragCurrent.y - dragStart.y),
    };
  }

  function onPointerDown(e: PointerEvent) {
    if (mode !== "select" || e.button !== 0) return;
    dragStart = { x: e.clientX, y: e.clientY };
    dragCurrent = dragStart;
    updateDragRect();
  }

  function onPointerMove(e: PointerEvent) {
    if (!dragStart) return;
    dragCurrent = { x: e.clientX, y: e.clientY };
    updateDragRect();
  }

  function onPointerUp(e: PointerEvent) {
    if (!dragStart) return;
    const start = dragStart;
    const end = { x: e.clientX, y: e.clientY };
    dragStart = undefined;
    dragCurrent = undefined;
    dragRect = undefined;

    const dx = Math.abs(end.x - start.x);
    const dy = Math.abs(end.y - start.y);

    if (dx < DRAG_THRESHOLD_PX && dy < DRAG_THRESHOLD_PX) {
      clickToggle(e);
    } else {
      boxSelect(start, end);
    }
  }

  // Single-point toggle: raycasts against the live Points object rather
  // than recomputing projections by hand, so it stays exact even as the
  // point size/threshold changes.
  function clickToggle(e: PointerEvent) {
    if (!cam || !pointsRef) return;

    const raycaster = new Raycaster();
    raycaster.params.Points = { threshold: 0.045 };
    raycaster.setFromCamera(ndcFromEvent(e), cam);

    const hit = raycaster.intersectObject(pointsRef)[0];
    if (!hit || hit.index === undefined) return;

    const node = nodes[hit.index]?.node;
    if (node === undefined) return;

    const next = new SvelteSet(selected);
    if (next.has(node)) {
      next.delete(node);
    } else {
      next.add(node);
    }
    selected = next;
    invalidate();
  }

  // Box-select only adds (never removes) - predictable regardless of
  // whether some nodes in the rectangle were already selected; use
  // clickToggle or clearSelection to remove.
  function boxSelect(start: { x: number; y: number }, end: { x: number; y: number }) {
    if (!cam) return;

    const rect = canvas.getBoundingClientRect();
    const minX = Math.min(start.x, end.x);
    const maxX = Math.max(start.x, end.x);
    const minY = Math.min(start.y, end.y);
    const maxY = Math.max(start.y, end.y);

    const next = new SvelteSet(selected);
    const v = new Vector3();
    for (const n of nodes) {
      v.set(n.x, n.y, n.z).project(cam);
      if (v.z > 1) continue; // behind the camera

      const screenX = rect.left + ((v.x + 1) / 2) * rect.width;
      const screenY = rect.top + ((1 - v.y) / 2) * rect.height;
      if (screenX >= minX && screenX <= maxX && screenY >= minY && screenY <= maxY) {
        next.add(n.node);
      }
    }
    selected = next;
    invalidate();
  }

  onMount(() => {
    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      canvas.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  });
</script>

<T.PerspectiveCamera makeDefault position={[1.5, 0.75, 1.5]} lookAt.y={0.075} bind:ref={cam}>
  <OrbitControls
    bind:ref={controls}
    enabled={mode === "orbit"}
    mouseButtons={{ LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.PAN, RIGHT: MOUSE.DOLLY }} />
</T.PerspectiveCamera>

<T.AmbientLight intensity={5} />

<T.Points bind:ref={pointsRef}>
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
