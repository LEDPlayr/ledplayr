<script lang="ts">
  import type { Point } from "#lib/shapes/path.js";

  import PhLightbulbFilamentDuotone from "~icons/ph/lightbulb-filament-duotone";
  import PhPlusCircleDuotone from "~icons/ph/plus-circle-duotone";
  import PhXBold from "~icons/ph/x-bold";

  import NumberField from "#lib/components/layout/NumberField.svelte";
  import { addPoint, shiftUnlit } from "#lib/shapes/path.js";

  /** The points along a path, as numbers */
  interface Props {
    points: Point[];
    closed?: boolean;
    /** Parts with no lights, if they can be turned off */
    unlit?: number[];
    onChange: (points: Point[], unlit: number[]) => void;
  }
  const { points, closed = false, unlit, onChange }: Props = $props();

  const parts = $derived(closed && points.length > 2 ? points.length : points.length - 1);
  const dark = $derived(unlit ?? []);

  function toggle(part: number) {
    const next = dark.includes(part) ? dark.filter((p) => p !== part) : [...dark, part];
    onChange(
      points,
      next.toSorted((a, b) => a - b),
    );
  }

  function add() {
    const next = addPoint(points, closed);
    const index = next.findIndex((p, i) => p !== points[i]);
    onChange(next, shiftUnlit(dark, index, true));
  }

  const AXES = ["X", "Y", "Z"];
</script>

<fieldset class="fieldset">
  <legend class="fieldset-legend">Points (m)</legend>
  <div
    class={[
      "grid max-h-80 items-center gap-2  overflow-y-auto",
      unlit ? "grid-cols-[1fr_1fr_1fr_auto_auto]" : "grid-cols-[1fr_1fr_1fr_auto]",
    ]}>
    {#each AXES as axis (axis)}
      <span class="opacity-60">{axis}</span>
    {/each}
    <span></span>
    {#if unlit}
      <span></span>
    {/if}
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
            onChange(points.with(i, next), dark);
          }} />
      {/each}
      <button
        class="btn btn-ghost btn-square btn-xs"
        aria-label={`Remove point ${i + 1}`}
        disabled={points.length <= 2}
        onclick={() => onChange(points.toSpliced(i, 1), shiftUnlit(dark, i, false))}>
        <PhXBold />
      </button>
      {#if unlit && i < parts}
        {@const lit = !dark.includes(i)}
        {@const to = i + 2 > points.length ? 1 : i + 2}
        <button
          class={["btn btn-ghost btn-square btn-xs", !lit && "opacity-30"]}
          aria-label={`Lights from point ${i + 1} to ${to}`}
          title={lit
            ? `Lights from point ${i + 1} to ${to}. Click to leave a gap.`
            : `No lights from point ${i + 1} to ${to}. Click to add them.`}
          aria-pressed={lit}
          disabled={lit && dark.length >= parts - 1}
          onclick={() => toggle(i)}>
          <PhLightbulbFilamentDuotone />
        </button>
      {:else if unlit}
        <span></span>
      {/if}
    {/each}
  </div>
  <div class="mt-1">
    <button class="btn btn-xs" onclick={add}>
      <PhPlusCircleDuotone />
      Add a point
    </button>
  </div>
</fieldset>
