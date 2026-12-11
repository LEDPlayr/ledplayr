<script lang="ts">
  import type { Shape } from "#lib/shapes/shape.js";

  import Checkbox from "#lib/components/layout/Checkbox.svelte";
  import Choice from "#lib/components/layout/Choice.svelte";
  import GridSettings from "#lib/components/layout/GridSettings.svelte";
  import NumberField from "#lib/components/layout/NumberField.svelte";
  import PointList from "#lib/components/layout/PointList.svelte";
  import RoundSettings from "#lib/components/layout/RoundSettings.svelte";
  import Spacing from "#lib/components/layout/Spacing.svelte";
  import StrandCounts from "#lib/components/layout/StrandCounts.svelte";
  import { dropSpacing } from "#lib/shapes/path.js";

  interface Props {
    shape: Shape;
    onChange: (shape: Shape) => void;
  }
  const { shape, onChange }: Props = $props();

  const MAX_LIGHTS = 5000;

  const GAPS = ["columns", "rows", "layers"];

  const pointEnds = [
    { value: false, name: "First point" },
    { value: true, name: "Last point" },
  ];
</script>

{#if shape.type === "round"}
  <RoundSettings {shape} maxLights={MAX_LIGHTS} {onChange} />
{:else if shape.type === "grid"}
  <GridSettings {shape} {onChange} />
{:else if shape.type === "drawing"}
  <fieldset class="fieldset">
    <legend class="fieldset-legend">Size</legend>
    <div class="flex flex-col gap-2">
      {#each GAPS as name, i (name)}
        <NumberField
          label={`Between ${name} (mm)`}
          value={shape.gaps[i] * 1000}
          min={1}
          digits={2}
          onChange={(mm) => {
            const gaps: typeof shape.gaps = [...shape.gaps];
            gaps[i] = mm / 1000;
            onChange({ ...shape, gaps });
          }} />
      {/each}
    </div>
  </fieldset>
{:else}
  <div class="flex flex-col gap-3">
    {#if shape.type === "path"}
      <PointList
        points={shape.points}
        closed={shape.closed}
        unlit={shape.unlit ?? []}
        onChange={(points, unlit) => onChange({ ...shape, points, unlit })} />
      <div class="flex flex-wrap gap-x-6 gap-y-2">
        <Checkbox
          label="Join the ends"
          checked={shape.closed}
          onChange={(closed) => onChange({ ...shape, closed })} />
        <Checkbox
          label="Curved"
          checked={shape.smooth}
          onChange={(smooth) => onChange({ ...shape, smooth })} />
      </div>
    {:else if shape.type === "drops"}
      <PointList points={shape.points} onChange={(points) => onChange({ ...shape, points })} />
    {:else}
      <fieldset class="fieldset">
        <legend class="fieldset-legend">Size</legend>
        <div class="flex flex-col gap-2">
          <NumberField
            label="Width (m)"
            value={shape.width}
            min={0.01}
            step={0.01}
            digits={3}
            onChange={(width) => onChange({ ...shape, width })} />
          <NumberField
            label="Height (m)"
            value={shape.height}
            min={0.01}
            step={0.01}
            digits={3}
            onChange={(height) => onChange({ ...shape, height })} />
          <NumberField
            label="Part of a circle (°)"
            value={shape.angle}
            min={10}
            max={360}
            step={5}
            digits={1}
            onChange={(angle) => onChange({ ...shape, angle })} />
        </div>
      </fieldset>
    {/if}

    <fieldset class="fieldset">
      <legend class="fieldset-legend">Lights</legend>
      <div class="flex flex-col gap-2">
        {#if shape.type === "drops"}
          <StrandCounts
            name="drop"
            counts={shape.counts}
            maxLights={MAX_LIGHTS}
            onChange={(counts) => onChange({ ...shape, counts })} />
          <NumberField
            label="Between lights (mm)"
            value={shape.gap * 1000}
            min={1}
            digits={1}
            onChange={(gap) => onChange({ ...shape, gap: gap / 1000 })} />
          {@const between = dropSpacing(shape)}
          {#if between !== undefined}
            <p class="opacity-60">Drops are {Math.round(between * 1000)}mm apart.</p>
          {/if}
        {:else}
          <NumberField
            label="Lights"
            value={shape.lights}
            min={1}
            max={MAX_LIGHTS}
            onChange={(lights) => onChange({ ...shape, lights })} />
          <Spacing {shape} maxLights={MAX_LIGHTS} {onChange} />
        {/if}
      </div>
    </fieldset>

    <fieldset class="fieldset">
      <legend class="fieldset-legend">Data order</legend>
      <div class="flex flex-col gap-2">
        {#if shape.type === "arc" && shape.angle >= 360}
          <Choice
            label="From the bottom, goes"
            value={shape.reverse}
            options={[
              { value: false, name: "Clockwise" },
              { value: true, name: "Anticlockwise" },
            ]}
            onChange={(reverse) => onChange({ ...shape, reverse })} />
        {:else}
          <Choice
            label="Starts at the"
            value={shape.reverse}
            options={shape.type === "arc"
              ? [
                  { value: false, name: "Left" },
                  { value: true, name: "Right" },
                ]
              : pointEnds}
            onChange={(reverse) => onChange({ ...shape, reverse })} />
        {/if}
        {#if shape.type === "drops"}
          <Choice
            label="Each drop starts at the"
            value={shape.fromBottom}
            options={[
              { value: false, name: "Top" },
              { value: true, name: "Bottom" },
            ]}
            onChange={(fromBottom) => onChange({ ...shape, fromBottom })} />
          <Checkbox
            label="Every other drop runs backwards"
            checked={shape.alternate}
            onChange={(alternate) => onChange({ ...shape, alternate })} />
        {/if}
      </div>
    </fieldset>
  </div>
{/if}
