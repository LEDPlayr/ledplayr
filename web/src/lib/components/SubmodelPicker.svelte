<script lang="ts">
  import type { DisplayNode } from "#lib/layout.js";

  import { T, useThrelte } from "@threlte/core";
  import { onMount } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { BufferGeometry, Color } from "three";

  import ShowScene from "#lib/components/ShowScene.svelte";
  import { LightMaterial } from "#lib/lightMaterial.js";
  import { STAGE } from "#lib/stage.js";

  /**
   * A 3D point-cloud selector, scoped to one model's own nodes, for building
   * up a `Submodel`'s free-form `nodes` set. Two selection interactions
   * (per the Submodels plan): click a single point to toggle it, or drag a
   * screen-space rectangle to bulk-add everything inside it, or with Alt held, to
   * take it all away. A third color
   * distinguishes nodes that already belong to a *different* submodel of
   * this model, since submodels are allowed to overlap.
   */
  interface Props {
    nodes: DisplayNode[];
    selected: Set<number>;
    otherSubmodelNodes: Set<number>;
    /** Shown in their own colour, such as a submodel being pointed at in a list */
    highlighted?: Set<number>;
    /** Controlled from outside (the page's Orbit/Select toggle lives
     * outside the `<Canvas>`, as plain HTML), not internal state. */
    mode: "orbit" | "select";
    /** The in-progress drag-select rectangle, in viewport (`position:
     * fixed`-compatible) coordinates, or `undefined` when not dragging -
     * exposed so the page can render a visual overlay outside the
     * `<Canvas>`'s WebGL context. */
    dragRect?: { x: number; y: number; width: number; height: number };
    /** The rectangle will take lights away, rather than add them */
    removing?: boolean;
  }
  let {
    nodes,
    selected = $bindable(),
    otherSubmodelNodes,
    highlighted = new Set(),
    mode,
    dragRect = $bindable(undefined),
    removing = $bindable(false),
  }: Props = $props();

  // Alt takes lights away, or Option on a Mac. So does Ctrl or Cmd, as some desktops move
  // the window on Alt-drag.
  const removes = (e: PointerEvent) => e.altKey || e.ctrlKey || e.metaKey;

  let scene: ReturnType<typeof ShowScene> | undefined = $state();
  const { canvas, invalidate } = useThrelte();

  let points: Float32Array = $derived(new Float32Array(nodes.flatMap((n) => [n.x, n.y, n.z])));

  const UNSELECTED_COLOR = new Color(STAGE.none);
  const SELECTED_COLOR = new Color(STAGE.selected);
  const OTHER_COLOR = new Color(STAGE.other);
  const HIGHLIGHT_COLOR = new Color(STAGE.pointedAt);

  let flatColors: Float32Array = $derived.by(() => {
    const arr = new Float32Array(nodes.length * 3);
    nodes.forEach((n, i) => {
      const c = selected.has(n.node)
        ? SELECTED_COLOR
        : highlighted.has(n.node)
          ? HIGHLIGHT_COLOR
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
    removing = removes(e);
    updateDragRect();
  }

  function onPointerMove(e: PointerEvent) {
    if (!dragStart) return;
    dragCurrent = { x: e.clientX, y: e.clientY };
    removing = removes(e);
    updateDragRect();
  }

  function onPointerUp(e: PointerEvent) {
    if (!dragStart) return;
    const start = dragStart;
    const end = { x: e.clientX, y: e.clientY };
    dragStart = undefined;
    dragCurrent = undefined;
    dragRect = undefined;
    removing = false;

    const dx = Math.abs(end.x - start.x);
    const dy = Math.abs(end.y - start.y);

    // Shorter than this is a click, which `ShowScene` handles
    if (dx >= DRAG_THRESHOLD_PX || dy >= DRAG_THRESHOLD_PX) {
      boxSelect(start, end, removes(e));
    }
  }

  function toggle(node: DisplayNode | undefined) {
    if (mode !== "select" || !node) return;
    const next = new SvelteSet(selected);
    if (!next.delete(node.node)) next.add(node.node);
    selected = next;
    invalidate();
  }

  // A box adds everything in it, or with `remove` takes it all away, whatever was
  // chosen in it before
  function boxSelect(
    start: { x: number; y: number },
    end: { x: number; y: number },
    remove: boolean,
  ) {
    const minX = Math.min(start.x, end.x);
    const maxX = Math.max(start.x, end.x);
    const minY = Math.min(start.y, end.y);
    const maxY = Math.max(start.y, end.y);

    const next = new SvelteSet(selected);
    for (const n of nodes) {
      const p = scene?.toScreen(n);
      if (p && p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY) {
        if (remove) next.delete(n.node);
        else next.add(n.node);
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

<ShowScene bind:this={scene} {nodes} orbit={mode === "orbit"} onPick={toggle}>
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
    <T is={LightMaterial} size={0.06} vertexColors toneMapped={false} />
  </T.Points>
</ShowScene>
