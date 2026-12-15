<script lang="ts">
  import type { OutlinePoint, Round } from "#lib/shapes/round.js";
  import type { Shape } from "#lib/shapes/shape.js";

  import PhPlusCircleDuotone from "~icons/ph/plus-circle-duotone";
  import PhXBold from "~icons/ph/x-bold";

  import Checkbox from "#lib/components/layout/Checkbox.svelte";
  import Choice from "#lib/components/layout/Choice.svelte";
  import NumberField from "#lib/components/layout/NumberField.svelte";
  import Spacing from "#lib/components/layout/Spacing.svelte";
  import StrandCounts from "#lib/components/layout/StrandCounts.svelte";
  import { addOutlinePoint, changeSweep, changeWinding } from "#lib/shapes/round.js";
  import { measure, setCounts, strandName } from "#lib/shapes/shape.js";

  interface Props {
    shape: Round;
    maxLights: number;
    onChange: (shape: Shape) => void;
  }
  const { shape, maxLights, onChange }: Props = $props();

  const MAX_TURNS = 200;

  function setPoint(index: number, change: Partial<OutlinePoint>) {
    const point = { ...shape.outline[index], ...change };
    onChange({ ...shape, outline: shape.outline.with(index, point) });
  }
</script>

<div class="flex flex-col gap-3">
  <fieldset class="fieldset">
    <legend class="fieldset-legend">Outline, from the top (m)</legend>
    <div class="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
      <span class="opacity-60">Height</span>
      <span class="opacity-60">Width</span>
      <span></span>
      {#each shape.outline.map((_, i) => i).reverse() as i (i)}
        <NumberField
          label={`Height of point ${i + 1}`}
          hideLabel
          value={shape.outline[i].height}
          step={0.01}
          digits={3}
          onChange={(height) => setPoint(i, { height })} />
        <NumberField
          label={`Width of point ${i + 1}`}
          hideLabel
          value={shape.outline[i].radius * 2}
          min={0}
          step={0.01}
          digits={3}
          onChange={(width) => setPoint(i, { radius: width / 2 })} />
        <button
          class="btn btn-ghost btn-square btn-xs"
          aria-label={`Remove point ${i + 1}`}
          disabled={shape.outline.length <= 2}
          onclick={() => onChange({ ...shape, outline: shape.outline.toSpliced(i, 1) })}>
          <PhXBold />
        </button>
      {/each}
    </div>
    <div class="mt-1 flex items-center justify-between gap-2">
      <button
        class="btn btn-xs"
        onclick={() => onChange({ ...shape, outline: addOutlinePoint(shape) })}>
        <PhPlusCircleDuotone />
        Add a point
      </button>
      <Checkbox
        label="Curved"
        checked={shape.smooth}
        onChange={(smooth) => onChange({ ...shape, smooth })} />
    </div>
  </fieldset>

  <NumberField
    label="Depth (% of width)"
    value={shape.depth * 100}
    min={1}
    max={1000}
    onChange={(depth) => onChange({ ...shape, depth: depth / 100 })} />

  <fieldset class="fieldset">
    <legend class="fieldset-legend">Lights</legend>
    <div class="flex flex-col gap-2">
      <Choice
        label="Run in"
        value={shape.winding.type}
        options={[
          { value: "spiral", name: "A spiral" },
          { value: "rings", name: "Rings" },
          { value: "strands", name: "Strands, up and down" },
        ]}
        onChange={(type) => onChange(changeWinding(shape, type))} />

      {#if shape.winding.type === "spiral"}
        {@const winding = shape.winding}
        <NumberField
          label="Turns"
          value={winding.turns}
          min={0.1}
          max={MAX_TURNS}
          step={0.5}
          digits={2}
          onChange={(turns) => onChange({ ...shape, winding: { ...winding, turns } })} />
        <NumberField
          label="Lights"
          value={winding.lights}
          min={1}
          max={maxLights}
          onChange={(lights) => onChange(setCounts(shape, [lights]))} />
      {:else}
        {#key shape.winding.type}
          <StrandCounts
            name={strandName(shape)}
            counts={shape.winding.counts}
            lengths={measure(shape).map((m) => m.length)}
            {maxLights}
            onChange={(counts) => onChange(setCounts(shape, counts))} />
        {/key}
      {/if}

      <Spacing {shape} {maxLights} {onChange} />
    </div>
  </fieldset>

  <fieldset class="fieldset">
    <legend class="fieldset-legend">Data order</legend>
    <div class="flex flex-col gap-2">
      <Choice
        label="Starts at the"
        value={shape.fromTop}
        options={[
          { value: false, name: "Bottom" },
          { value: true, name: "Top" },
        ]}
        onChange={(fromTop) => onChange({ ...shape, fromTop })} />
      <Choice
        label="From above, goes"
        value={shape.clockwise}
        options={[
          { value: true, name: "Clockwise" },
          { value: false, name: "Anticlockwise" },
        ]}
        onChange={(clockwise) => onChange({ ...shape, clockwise })} />
      <NumberField
        label="Start angle (°)"
        value={shape.start}
        min={-360}
        max={360}
        step={5}
        digits={1}
        onChange={(start) => onChange({ ...shape, start })} />
      {#if shape.winding.type !== "spiral"}
        <NumberField
          label="Goes round (°)"
          value={shape.sweep}
          min={1}
          max={360}
          step={5}
          digits={1}
          onChange={(sweep) => onChange(changeSweep(shape, sweep))} />
        <Checkbox
          label={`Every other ${strandName(shape)} runs backwards`}
          checked={shape.alternate}
          onChange={(alternate) => onChange({ ...shape, alternate })} />
      {/if}
      <p class="opacity-60">An angle of 0° is the front, and 90° is the right.</p>
    </div>
  </fieldset>
</div>
