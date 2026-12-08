<script lang="ts">
  import type { Point } from "#lib/shapes/path.js";

  import PhPlus from "~icons/ph/plus";
  import PhTrash from "~icons/ph/trash";

  import NumberField from "#lib/components/layout/NumberField.svelte";
  import { addPoint } from "#lib/shapes/path.js";

  /** The points along a path, as numbers */
  interface Props {
    points: Point[];
    closed?: boolean;
    onChange: (points: Point[]) => void;
  }
  const { points, closed = false, onChange }: Props = $props();

  const AXES = ["X", "Y", "Z"];
</script>

<fieldset class="fieldset">
  <legend class="fieldset-legend">Points (m)</legend>
  <div class="grid max-h-80 grid-cols-[1fr_1fr_1fr_auto] items-center gap-2 overflow-y-auto">
    {#each AXES as axis (axis)}
      <span class="opacity-60">{axis}</span>
    {/each}
    <span></span>
    {#each points as point, i (i)}
      {#each AXES as axis, a (axis)}
        <NumberField
          label={`${axis} of point ${i + 1}`}
          hideLabel
          value={point[a]}
          step={0.01}
          digits={3}
          onChange={(value) => {
            const next: Point = [...point];
            next[a] = value;
            onChange(points.with(i, next));
          }} />
      {/each}
      <button
        class="btn btn-ghost btn-square btn-xs"
        aria-label={`Remove point ${i + 1}`}
        disabled={points.length <= 2}
        onclick={() => onChange(points.toSpliced(i, 1))}>
        <PhTrash />
      </button>
    {/each}
  </div>
  <div class="mt-1">
    <button class="btn btn-xs" onclick={() => onChange(addPoint(points, closed))}>
      <PhPlus />
      Add a point
    </button>
  </div>
</fieldset>
