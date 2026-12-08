<script lang="ts">
  import type { Grid } from "#lib/shapes/grid.js";

  import Checkbox from "#lib/components/layout/Checkbox.svelte";
  import Choice from "#lib/components/layout/Choice.svelte";
  import NumberField from "#lib/components/layout/NumberField.svelte";
  import { cornerOf, CORNERS, fromCorner, gridSize, panelCorners } from "#lib/shapes/grid.js";

  interface Props {
    shape: Grid;
    onChange: (shape: Grid) => void;
  }
  const { shape, onChange }: Props = $props();

  const MAX_LIGHTS = 20000;

  const size = $derived(gridSize(shape));
  const panels = $derived(shape.panelsAcross * shape.panelsDown);
  /** The most a setting can be without there being too many lights */
  const most = (value: number) =>
    Math.max(1, Math.floor((MAX_LIGHTS * value) / (size.across * size.down)));
  const line = $derived(shape.vertical ? "column" : "row");

  const gap = (length: number, lights: number) =>
    lights > 1 ? (length / (lights - 1)) * 1000 : undefined;

  const cornerOptions = CORNERS.map((value) => ({
    value,
    name: value[0].toUpperCase() + value.slice(1),
  }));
</script>

<div class="flex flex-col gap-3">
  <fieldset class="fieldset">
    <legend class="fieldset-legend">Lights</legend>
    <div class="grid grid-cols-2 gap-2">
      <NumberField
        label="Columns"
        value={shape.columns}
        min={1}
        max={most(shape.columns)}
        onChange={(columns) => onChange({ ...shape, columns })} />
      <NumberField
        label="Rows"
        value={shape.rows}
        min={1}
        max={most(shape.rows)}
        onChange={(rows) => onChange({ ...shape, rows })} />
    </div>
    <p class="opacity-60">
      {#if panels > 1}
        On each panel. That's {size.across} × {size.down} altogether.
      {/if}
    </p>
  </fieldset>

  <fieldset class="fieldset">
    <legend class="fieldset-legend">Panels</legend>
    <div class="grid grid-cols-2 gap-2">
      <NumberField
        label="Across"
        value={shape.panelsAcross}
        min={1}
        max={most(shape.panelsAcross)}
        onChange={(panelsAcross) => onChange({ ...shape, panelsAcross })} />
      <NumberField
        label="Down"
        value={shape.panelsDown}
        min={1}
        max={most(shape.panelsDown)}
        onChange={(panelsDown) => onChange({ ...shape, panelsDown })} />
    </div>
    {#if shape.panelsDown > 1}
      <Checkbox
        label={shape.panelsAcross > 1
          ? "Every other row of panels runs backwards, upside down"
          : "Every other panel is upside down"}
        checked={shape.alternatePanels}
        onChange={(alternatePanels) => onChange({ ...shape, alternatePanels })} />
    {/if}
    {#if panels > 1}
      <Checkbox
        label="Choose where each panel starts"
        checked={shape.panelCorners !== undefined}
        onChange={(choose) =>
          onChange({ ...shape, panelCorners: choose ? panelCorners(shape) : undefined })} />
      {#if shape.panelCorners}
        {@const corners = panelCorners(shape)}
        <div class="flex max-h-60 flex-col gap-2 overflow-y-auto">
          {#each corners as corner, i (i)}
            <Choice
              label={`Panel ${i + 1}`}
              value={corner}
              options={cornerOptions}
              onChange={(next) =>
                onChange({ ...shape, panelCorners: corners.with(i, next) })} />
          {/each}
        </div>
        <p class="opacity-60">Panels are numbered in the order the data reaches them.</p>
      {/if}
    {/if}
  </fieldset>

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
      {#if size.across > 1}
        <NumberField
          label="Between columns (mm)"
          value={gap(shape.width, size.across)}
          min={0.5}
          digits={2}
          onChange={(mm) => onChange({ ...shape, width: (mm * (size.across - 1)) / 1000 })} />
      {/if}
      {#if size.down > 1}
        <NumberField
          label="Between rows (mm)"
          value={gap(shape.height, size.down)}
          min={0.5}
          digits={2}
          onChange={(mm) => onChange({ ...shape, height: (mm * (size.down - 1)) / 1000 })} />
      {/if}
    </div>
  </fieldset>

  <fieldset class="fieldset">
    <legend class="fieldset-legend">Data order</legend>
    <div class="flex flex-col gap-2">
      <Choice
        label="Starts at the"
        value={cornerOf(shape)}
        options={cornerOptions}
        onChange={(corner) => onChange({ ...shape, ...fromCorner(corner) })} />
      <Choice
        label="Runs in"
        value={shape.vertical}
        options={[
          { value: false, name: "Rows" },
          { value: true, name: "Columns" },
        ]}
        onChange={(vertical) => onChange({ ...shape, vertical })} />
      <Checkbox
        label={`Every other ${line} runs backwards`}
        checked={shape.alternate}
        onChange={(alternate) => onChange({ ...shape, alternate })} />
    </div>
  </fieldset>
</div>
