<script lang="ts">
  import type { Color, Mesh } from "#lib/client/index.js";
  import type { LayoutIndex } from "#lib/layout.js";
  import type { CamPos } from "#lib/types.js";

  import { T, useThrelte } from "@threlte/core";
  import { Box3, BufferAttribute, BufferGeometry, Vector3 } from "three";

  import ShowScene from "#lib/components/ShowScene.svelte";
  import { modelOfNode } from "#lib/layout.js";
  import { LightMaterial } from "#lib/lightMaterial.js";
  import { STAGE } from "#lib/stage.js";

  /** The show as it would look with every light set to one of `colors`. */
  interface Props {
    index: LayoutIndex;
    /** A color for each of `index.nodes` */
    colors: Color[];
    light?: number;
    meshes: Mesh[];
    selectedId?: string;
    /** Called when the view is clicked, with the model that was clicked on */
    onSelect?: (modelId: string | undefined) => void;
  }
  const { index, colors, light, meshes, selectedId, onSelect }: Props = $props();

  let scene: ReturnType<typeof ShowScene> | undefined = $state();

  const { invalidate } = useThrelte();

  const geometry = $derived.by(() => {
    const g = new BufferGeometry();
    const positions = new Float32Array(index.nodes.flatMap((n) => [n.x, n.y, n.z]));
    g.setAttribute("position", new BufferAttribute(positions, 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(positions.length), 3));
    return g;
  });

  // Lights that are off, or nearly, are drawn as dim grey so the layout can
  // still be seen. This is only for display: the real lights are off.
  const UNLIT = 60;

  // Colors change every frame, so reuse the same buffer rather than giving the
  // graphics card a new one each time
  $effect(() => {
    const attribute = geometry.getAttribute("color");
    colors.forEach((c, i) => {
      if (i >= attribute.count) return;
      const grey = Math.max(0, UNLIT - Math.max(c.r, c.g, c.b));
      attribute.setXYZ(i, (c.r + grey) / 255, (c.g + grey) / 255, (c.b + grey) / 255);
    });
    attribute.needsUpdate = true;
    invalidate();
  });

  const selectionBox = $derived.by(() => {
    const nodes = selectedId ? index.models.get(selectedId)?.nodes : undefined;
    if (!nodes?.length) return undefined;
    const points = nodes.map((n) => new Vector3(n.x, n.y, n.z));
    return new Box3().setFromPoints(points).expandByScalar(0.06);
  });

  /** Point the camera at a model, or at everything */
  export function focus(id?: string) {
    scene?.focus(id ? index.models.get(id)?.nodes : undefined);
  }

  export function getCamera(): CamPos | undefined {
    return scene?.getCamera();
  }

  export function restoreCamera(pos: CamPos) {
    scene?.restoreCamera(pos);
  }
</script>

<ShowScene
  bind:this={scene}
  nodes={index.nodes}
  {meshes}
  {light}
  onPick={onSelect && ((node) => onSelect(node && modelOfNode(index, node)?.id))}>
  <T.Points>
    <T is={geometry} />
    <!-- Tone mapping is for the house. LED colors should be shown as they are. -->
    <T is={LightMaterial} size={0.06} vertexColors toneMapped={false} />
  </T.Points>

  {#if selectionBox}
    <T.Box3Helper args={[selectionBox, STAGE.selected]} />
  {/if}
</ShowScene>
