<script lang="ts">
  import type { Group } from "three";
  import type { Layout, Mesh, Model, Placement } from "#lib/client/index.js";
  import type { Point } from "#lib/shapes/path.js";
  import type { Shape } from "#lib/shapes/shape.js";

  import { T } from "@threlte/core";
  import { TransformControls } from "@threlte/extras";
  import { BufferAttribute, BufferGeometry, Color, MathUtils, Vector3 } from "three";

  import ShapeHandles from "#lib/components/layout/ShapeHandles.svelte";
  import ShowScene from "#lib/components/ShowScene.svelte";
  import { indexLayout, modelOfNode } from "#lib/layout.js";
  import { LightMarkerMaterial, LightMaterial } from "#lib/lightMaterial.js";
  import { shapeOf } from "#lib/shapes/shape.js";
  import { STAGE } from "#lib/stage.js";

  interface Props {
    layout: Layout;
    meshes: Mesh[];
    selectedId: string | undefined;
    mode: "translate" | "rotate" | "shape";
    snap: boolean;
    /** Show which way the data runs */
    showOrder: boolean;
    /** An earlier version of a model, to compare it with */
    ghost?: Model;
    /** Points being traced on the house, in world space */
    tracing?: Point[];
    /** Called with a point on the house that's been clicked while tracing */
    onTrace?: (point: Point) => void;
    /** Drag points on to the house */
    stick?: boolean;
    /** Lights in the selected model to point out */
    highlighted?: number[];
    /** Called with the model and the light's place in it, when one is clicked */
    onPickLight?: (id: string, light: number) => void;
    /** Lights in the group being edited, by model: all of them, or some by index */
    members?: Record<string, "all" | number[]>;
    /** Called instead of selecting a model when one is clicked */
    onPickModel?: (id: string) => void;
    onPlace: (id: string, placement: Placement) => void;
    /** `amend` is set when this carries on from the last change */
    onReshape: (id: string, shape: Shape, amend: boolean) => void;
  }
  let {
    layout,
    meshes,
    selectedId = $bindable(),
    mode,
    snap,
    showOrder,
    ghost,
    tracing,
    onTrace,
    stick = false,
    highlighted = [],
    onPickLight,
    members = {},
    onPickModel,
    onPlace,
    onReshape,
  }: Props = $props();

  const index = $derived(indexLayout(layout));

  let scene: ReturnType<typeof ShowScene> | undefined = $state();
  const groups: Record<string, Group | undefined> = $state({});
  // A model that's gone, such as by undoing its adding, leaves its group behind here
  const selectedGroup = $derived(
    selectedId && layout.models.some((m) => m.id === selectedId)
      ? groups[selectedId]
      : undefined,
  );

  /** How far out from the house traced points are, in metres */
  const STAND_OFF = 0.02;

  const traced = $derived(
    tracing && new BufferGeometry().setFromPoints(tracing.map((p) => new Vector3(...p))),
  );

  const FIRST = new Color(STAGE.first);
  const LAST = new Color(STAGE.last);

  // Nodes are only replaced when a model changes shape, so moving a model
  // doesn't upload its lights to the graphics card again
  function geometry(nodes: Model["nodes"]): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(nodes.flat()), 3));
    const colors = nodes.flatMap((_, i) =>
      FIRST.clone()
        .lerp(LAST, i / Math.max(1, nodes.length - 1))
        .toArray(),
    );
    g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
    return g;
  }

  /** Where the wire goes from one model to the next, as pairs of points */
  const links = $derived.by(() => {
    const points = index.layout.controllers.flatMap((c) => {
      const parts = c.wiring.flatMap((w) => {
        const nodes = "model_id" in w ? index.models.get(w.model_id)?.nodes : undefined;
        if (!("model_id" in w) || !nodes?.length) return [];
        const start = w.range?.start ?? 0;
        return [nodes.slice(start, start + (w.range?.count ?? nodes.length))];
      });
      return parts.slice(1).flatMap((part, i) => {
        const ends = [parts[i].at(-1), part[0]];
        return ends.every((n) => n !== undefined) ? ends.flatMap((n) => [n.x, n.y, n.z]) : [];
      });
    });
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
    return g;
  });

  /** Point the camera at a model, or at everything */
  export function focus(id?: string) {
    scene?.focus(id ? index.models.get(id)?.nodes : undefined);
  }

  /** Somewhere in view to put a new model */
  export function emptySpot(clearance: number): [number, number, number] {
    return scene?.emptySpot(clearance).toArray() ?? [0, 0, 0];
  }

  // The gizmo moves the group directly while it's being dragged. Only the
  // result is recorded, so a drag is one step to undo.
  function placed() {
    if (!selectedId || !selectedGroup) return;
    const { position: p, rotation: r } = selectedGroup;
    onPlace(selectedId, { position: [p.x, p.y, p.z], rotation: [r.x, r.y, r.z] });
  }

  // Clicking a handle without dragging it isn't clicking on what's behind it
  let usedGizmo = false;
</script>

<svelte:window
  onpointerdowncapture={() => {
    usedGizmo = false;
  }} />

<ShowScene
  bind:this={scene}
  nodes={index.nodes}
  {meshes}
  onPick={(node, at) => {
    if (tracing) {
      const point = scene?.surfaceAt(at.x, at.y, STAND_OFF);
      if (point) onTrace?.(point.toArray());
      return;
    }
    if (usedGizmo) return;
    const id = node && modelOfNode(index, node)?.id;
    if (onPickModel) {
      if (id) onPickModel(id);
      return;
    }
    selectedId = id;
    if (node && id) onPickLight?.(id, index.models.get(id)?.nodes.indexOf(node) ?? 0);
  }}>
  {#each layout.models as model (model.id)}
    {@const nodes = model.nodes}
    <T.Group
      bind:ref={groups[model.id]}
      position={model.placement.position}
      rotation={model.placement.rotation}>
      {#if showOrder}
        <!-- After the house, then the marker behind the first light -->
        <T.Points renderOrder={2}>
          <T is={geometry(nodes)} />
          <T
            is={LightMaterial}
            size={model.id === selectedId ? 0.08 : 0.06}
            vertexColors
            toneMapped={false} />
        </T.Points>
        <T.Line>
          <T is={geometry(nodes)} />
          <T.LineBasicMaterial vertexColors toneMapped={false} />
        </T.Line>
        <T.Points renderOrder={1}>
          <T is={geometry(nodes.slice(0, 1))} />
          <T
            is={LightMarkerMaterial}
            size={0.14}
            color={STAGE.bright}
            depthWrite={false}
            toneMapped={false} />
        </T.Points>
      {:else}
        <T.Points>
          <T is={geometry(nodes)} />
          <T
            is={LightMaterial}
            size={model.id === selectedId ? 0.08 : 0.06}
            color={model.id === selectedId
              ? STAGE.selected
              : members[model.id] === "all"
                ? STAGE.member
                : STAGE.unselected} />
        </T.Points>
      {/if}

      {@const part = members[model.id]}
      {#if Array.isArray(part)}
        <T.Points renderOrder={3}>
          <T is={geometry(part.map((i) => nodes[i]).filter((n) => n !== undefined))} />
          <T is={LightMaterial} size={0.07} color={STAGE.member} />
        </T.Points>
      {/if}

      {#if model.id === selectedId && highlighted.length > 0}
        <T.Points renderOrder={3}>
          <T is={geometry(highlighted.map((i) => nodes[i]).filter((n) => n !== undefined))} />
          <T is={LightMaterial} size={0.11} color={STAGE.bright} toneMapped={false} />
        </T.Points>
      {/if}

      {@const shape = model.id === selectedId && mode === "shape" && shapeOf(model)}
      {@const group = groups[model.id]}
      {#if shape && group}
        <ShapeHandles
          {shape}
          {group}
          {snap}
          surface={stick ? (e) => scene?.surfaceAt(e.clientX, e.clientY, STAND_OFF) : undefined}
          onChange={(next, amend) => onReshape(model.id, next, amend)} />
      {/if}
    </T.Group>
  {/each}

  {#if ghost}
    <T.Points
      position={ghost.placement.position}
      rotation={ghost.placement.rotation}
      renderOrder={1}>
      <T is={geometry(ghost.nodes)} />
      <T is={LightMaterial} size={0.06} color={STAGE.ghost} toneMapped={false} />
    </T.Points>
  {/if}

  {#if traced}
    <T.Line renderOrder={3}>
      <T is={traced} />
      <T.LineBasicMaterial
        color={STAGE.bright}
        depthTest={false}
        transparent
        toneMapped={false} />
    </T.Line>
    <T.Points renderOrder={4}>
      <T is={traced} />
      <T
        is={LightMarkerMaterial}
        size={1}
        color={STAGE.member}
        depthTest={false}
        transparent
        toneMapped={false} />
    </T.Points>
  {/if}

  {#if showOrder}
    <T.LineSegments>
      <T is={links} />
      <T.LineBasicMaterial color={STAGE.bright} toneMapped={false} />
    </T.LineSegments>
  {/if}

  {#if selectedGroup && mode !== "shape"}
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
</ShowScene>
