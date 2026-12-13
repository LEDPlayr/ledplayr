<script lang="ts">
  import { tick } from "svelte";
  import { MathUtils } from "three";

  /** A number that changes when the user has finished typing it. */
  interface Props {
    label: string;
    value: number | undefined;
    min?: number;
    max?: number;
    step?: number;
    /** Decimal places */
    digits?: number;
    /** For when there's no room for the label */
    hideLabel?: boolean;
    onChange: (value: number) => void;
  }
  const {
    label,
    value,
    min = -Infinity,
    max = Infinity,
    step = 1,
    digits = 0,
    hideLabel = false,
    onChange,
  }: Props = $props();

  const shown = $derived(value === undefined ? "" : String(Number(value.toFixed(digits))));

  async function change(input: HTMLInputElement) {
    const typed = input.valueAsNumber;
    if (Number.isFinite(typed) && input.value !== shown) {
      onChange(Number(MathUtils.clamp(typed, min, max).toFixed(digits)));
      await tick();
    }
    // It may have been out of range, or the user may have changed their mind
    input.value = shown;
  }
</script>

<label class="input input-sm w-full">
  {#if !hideLabel}
    <span class="label">{label}</span>
  {/if}
  <input
    type="number"
    aria-label={label}
    min={Number.isFinite(min) ? min : undefined}
    max={Number.isFinite(max) ? max : undefined}
    {step}
    value={shown}
    onchange={(e) => change(e.currentTarget)} />
</label>
