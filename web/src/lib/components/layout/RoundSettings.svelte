<script lang="ts">
  import type { OutlinePoint, Round, Winding } from "#lib/shapes/round.js";

  import PhPlus from "~icons/ph/plus";
  import PhTrash from "~icons/ph/trash";

  import { MathUtils } from "three";

  import NumberField from "#lib/components/layout/NumberField.svelte";
  import {
    addOutlinePoint,
    changeSweep,
    changeWinding,
    roundCounts,
    setRoundCounts,
  } from "#lib/shapes/round.js";
  import { measure } from "#lib/shapes/shape.js";
  import { countForSpacing, shareOut, spacing } from "#lib/shapes/wire.js";

  interface Props {
    shape: Round;
    onChange: (shape: Round) => void;
  }
  const { shape, onChange }: Props = $props();

  const MAX_LIGHTS = 5000;
  const MAX_STRANDS = 200;

  const counts = $derived(roundCounts(shape));
  const total = $derived(counts.reduce((a, b) => a + b, 0));
  const sizes = $derived(measure(shape));
  const gaps = $derived(
    sizes
      .map((s, i) => spacing(s.length, s.closed, counts[i]))
      .filter((gap) => gap !== undefined),
  );
  const averageGap = $derived(
    gaps.length > 0 ? gaps.reduce((a, b) => a + b, 0) / gaps.length : undefined,
  );

  const strandName = $derived(shape.winding.type === "rings" ? "ring" : "strand");
  const allSame = $derived(counts.every((c) => c === counts[0]));
  let wantDifferent = $state(false);
  const different = $derived(wantDifferent || !allSame);
  let shareTotal = $derived(total);

  const mm = (metres: number) => Math.round(metres * 1000);

  function setPoint(index: number, change: Partial<OutlinePoint>) {
    const point = { ...shape.outline[index], ...change };
    onChange({ ...shape, outline: shape.outline.with(index, point) });
  }

  function setCounts(next: number[]) {
    onChange(
      setRoundCounts(
        shape,
        next.map((c) => MathUtils.clamp(Math.round(c), 1, MAX_LIGHTS)),
      ),
    );
  }

  /** Work out the number of lights from the gap between them */
  function setSpacing(gap: number) {
    const fitted = sizes.map((s) => countForSpacing(s.length, s.closed, gap));
    if (different) {
      setCounts(fitted);
    } else {
      const average = fitted.reduce((a, b) => a + b, 0) / fitted.length;
      setCounts(fitted.map(() => average));
    }
  }

  function setStrands(count: number) {
    setCounts(Array.from({ length: count }, (_, i) => counts[i] ?? counts[counts.length - 1]));
  }

  function setDifferent(value: boolean) {
    wantDifferent = value;
    if (!value && !allSame) setCounts(counts.map(() => total / counts.length));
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
          <PhTrash />
        </button>
      {/each}
    </div>
    <div class="mt-1 flex items-center justify-between gap-2">
      <button
        class="btn btn-xs"
        onclick={() => onChange({ ...shape, outline: addOutlinePoint(shape) })}>
        <PhPlus />
        Add a point
      </button>
      <label class="label">
        <input
          type="checkbox"
          class="checkbox checkbox-sm"
          checked={shape.smooth}
          onchange={(e) => onChange({ ...shape, smooth: e.currentTarget.checked })} />
        Curved
      </label>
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
      <label class="select select-sm w-full">
        <span class="label">Run in</span>
        <select
          bind:value={
            () => shape.winding.type,
            (type: Winding["type"]) => {
              wantDifferent = false;
              onChange(changeWinding(shape, type));
            }
          }>
          <option value="spiral">A spiral</option>
          <option value="rings">Rings</option>
          <option value="strands">Strands, up and down</option>
        </select>
      </label>

      {#if shape.winding.type === "spiral"}
        {@const winding = shape.winding}
        <NumberField
          label="Turns"
          value={winding.turns}
          min={0.1}
          max={MAX_STRANDS}
          step={0.5}
          digits={2}
          onChange={(turns) => onChange({ ...shape, winding: { ...winding, turns } })} />
        <NumberField
          label="Lights"
          value={winding.lights}
          min={1}
          max={MAX_LIGHTS}
          onChange={(lights) => setCounts([lights])} />
      {:else}
        <NumberField
          label={shape.winding.type === "rings" ? "Rings" : "Strands"}
          value={counts.length}
          min={1}
          max={MAX_STRANDS}
          onChange={setStrands} />
        <label class="label">
          <input
            type="checkbox"
            class="checkbox checkbox-sm"
            checked={!different}
            onchange={(e) => setDifferent(!e.currentTarget.checked)} />
          Same number of lights in each
        </label>
        {#if different}
          <div class="grid max-h-48 grid-cols-2 gap-2 overflow-y-auto">
            {#each counts as count, i (i)}
              <NumberField
                label={`${i + 1}`}
                value={count}
                min={1}
                max={MAX_LIGHTS}
                onChange={(c) => setCounts(counts.with(i, c))} />
            {/each}
          </div>
          <div class="join">
            <label class="input input-sm join-item grow">
              <span class="label">Total</span>
              <input
                type="number"
                min={counts.length}
                max={MAX_LIGHTS}
                bind:value={shareTotal} />
            </label>
            <button
              class="btn btn-sm join-item"
              title={`Give longer ${strandName}s more lights`}
              disabled={!(shareTotal >= counts.length && shareTotal <= MAX_LIGHTS)}
              onclick={() =>
                setCounts(
                  shareOut(
                    Math.round(shareTotal),
                    sizes.map((s) => s.length),
                  ),
                )}>
              Share out by length
            </button>
          </div>
        {:else}
          <NumberField
            label={`Lights in each ${strandName}`}
            value={counts[0]}
            min={1}
            max={MAX_LIGHTS}
            onChange={(c) => setCounts(counts.map(() => c))} />
        {/if}
      {/if}

      <NumberField
        label="Spacing (mm)"
        value={averageGap && averageGap * 1000}
        min={1}
        digits={1}
        onChange={(gap) => setSpacing(gap / 1000)} />
      <p class="opacity-60">
        {#if gaps.length > 0 && mm(Math.max(...gaps)) > mm(Math.min(...gaps))}
          Lights are {mm(Math.min(...gaps))} to {mm(Math.max(...gaps))}mm apart.
        {/if}
        Change the spacing to work out the number of lights.
      </p>
    </div>
  </fieldset>

  <fieldset class="fieldset">
    <legend class="fieldset-legend">Data order</legend>
    <div class="flex flex-col gap-2">
      <label class="select select-sm w-full">
        <span class="label">Starts at the</span>
        <select
          bind:value={
            () => (shape.fromTop ? "top" : "bottom"),
            (end) => onChange({ ...shape, fromTop: end === "top" })
          }>
          <option value="bottom">Bottom</option>
          <option value="top">Top</option>
        </select>
      </label>
      <label class="select select-sm w-full">
        <span class="label">From above, goes</span>
        <select
          bind:value={
            () => (shape.clockwise ? "cw" : "ccw"),
            (way) => onChange({ ...shape, clockwise: way === "cw" })
          }>
          <option value="cw">Clockwise</option>
          <option value="ccw">Anticlockwise</option>
        </select>
      </label>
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
        <label class="label">
          <input
            type="checkbox"
            class="checkbox checkbox-sm"
            checked={shape.alternate}
            onchange={(e) => onChange({ ...shape, alternate: e.currentTarget.checked })} />
          Every other {strandName} runs backwards
        </label>
      {/if}
      <p class="opacity-60">An angle of 0° is the front, and 90° is the right.</p>
    </div>
  </fieldset>
</div>
