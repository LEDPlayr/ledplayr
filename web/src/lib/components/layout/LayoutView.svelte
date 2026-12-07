<script lang="ts">
  import type { Group } from "three";
  import type { Layout, Mesh, Model, Placement } from "#lib/client/index.js";

  import { T } from "@threlte/core";
  import { TransformControls } from "@threlte/extras";
  import { BufferAttribute, BufferGeometry, MathUtils } from "three";

  import ShowScene from "#lib/components/ShowScene.svelte";
  import { indexLayout, modelOfNode } from "#lib/layout.js";

  interface Props {
    layout: Layout;
    meshes: Mesh[];
    selectedId: string | undefined;
    mode: "translate" | "rotate";
    snap: boolean;
    onPlace: (id: string, placement: Placement) => void;
  }
  let { layout, meshes, selectedId = $bindable(), mode, snap, onPlace }: Props = $props();

  const index = $derived(indexLayout(layout));

  let scene: ReturnType<typeof ShowScene> | undefined = $state();
  const groups: Record<string, Group | undefined> = $state({});
  const selectedGroup = $derived(selectedId ? groups[selectedId] : undefined);

  const SELECTED = "#00ff99";
  const UNSELECTED = "#ffd9a0";

  // Nodes are only replaced when a model changes shape, so moving a model
  // doesn't upload its lights to the graphics card again
  function geometry(nodes: Model["nodes"]): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(nodes.flat()), 3));
    return g;
  }

  /** Point the camera at a model, or at everything */
  export function focus(id?: string) {
    scene?.focus(id ? index.models.get(id)?.nodes : undefined);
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
  onPick={(node) => {
    if (!usedGizmo) selectedId = node && modelOfNode(index, node)?.id;
  }}>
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
</ShowScene>
