<script lang="ts">
  import { MathUtils } from "three";

  import NumberField from "#lib/components/layout/NumberField.svelte";
  import { repeatPattern } from "#lib/shapes/path.js";
  import { shareOut } from "#lib/shapes/wire.js";

  /** How many strands there are, and the lights in each */
  interface Props {
    /** What a strand is called, such as "ring" */
    name: string;
    counts: number[];
    /** For sharing lights out, if the strands have a length of their own */
    lengths?: number[];
    maxLights: number;
    onChange: (counts: number[]) => void;
  }
  const { name, counts, lengths, maxLights, onChange }: Props = $props();

  const MAX_STRANDS = 200;

  const total = $derived(counts.reduce((a, b) => a + b, 0));
  const allSame = $derived(counts.every((c) => c === counts[0]));
  let wantDifferent = $state(false);
  const different = $derived(wantDifferent || !allSame);
  let shareTotal = $derived(total);
  let pattern = $state("");

  const patternCounts = $derived(
    pattern
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number),
  );
  const patternValid = $derived(
    patternCounts.length > 0 && patternCounts.every((c) => Number.isInteger(c) && c > 0),
  );

  function set(next: number[]) {
    onChange(next.map((c) => MathUtils.clamp(Math.round(c), 1, maxLights)));
  }

  function setDifferent(value: boolean) {
    wantDifferent = value;
    if (!value && !allSame) set(counts.map(() => total / counts.length));
  }
</script>

<NumberField
  label={`${name[0].toUpperCase()}${name.slice(1)}s`}
  value={counts.length}
  min={1}
  max={MAX_STRANDS}
  onChange={(length) => set(Array.from({ length }, (_, i) => counts[i] ?? counts.at(-1)))} />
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
        max={maxLights}
        onChange={(c) => set(counts.with(i, c))} />
    {/each}
  </div>
  {#if lengths}
    <div class="join">
      <label class="input input-sm join-item grow">
        <span class="label">Total</span>
        <input type="number" min={counts.length} max={maxLights} bind:value={shareTotal} />
      </label>
      <button
        class="btn btn-sm join-item"
        title={`Give longer ${name}s more lights`}
        disabled={!(shareTotal >= counts.length && shareTotal <= maxLights)}
        onclick={() => set(shareOut(Math.round(shareTotal), lengths))}>
        Share out by length
      </button>
    </div>
  {:else}
    <div class="join">
      <label class="input input-sm join-item grow">
        <span class="label">Pattern</span>
        <input type="text" placeholder="3, 5, 4, 7" bind:value={pattern} />
      </label>
      <button
        class="btn btn-sm join-item"
        title={`Repeat these numbers along all the ${name}s`}
        disabled={!patternValid}
        onclick={() => set(repeatPattern(patternCounts, counts.length))}>
        Repeat
      </button>
    </div>
  {/if}
{:else}
  <NumberField
    label={`Lights in each ${name}`}
    value={counts[0]}
    min={1}
    max={maxLights}
    onChange={(c) => set(counts.map(() => c))} />
{/if}
