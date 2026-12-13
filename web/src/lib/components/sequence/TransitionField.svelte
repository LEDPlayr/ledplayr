<script lang="ts">
  import type { Transition, TransitionKind } from "#lib/transitions.js";

  import { newTransition, TRANSITIONS } from "#lib/transitions.js";

  interface Props {
    /** "In" or "Out" */
    label: string;
    value: Transition | undefined;
    stepTimeMs: number;
  }
  let { label, value = $bindable(), stepTimeMs }: Props = $props();

  const option = $derived(TRANSITIONS.find((t) => t.kind === value?.kind));
  const seconds = $derived(value ? Math.round(value.frames * stepTimeMs) / 1000 : 0);

  function pick(kind: TransitionKind | "") {
    // A second, to start with
    const frames = value?.frames ?? Math.max(1, Math.round(1000 / stepTimeMs));
    value = kind ? newTransition(kind, frames) : undefined;
  }

  function setSeconds(s: number) {
    if (value && s > 0) value.frames = Math.max(1, Math.round((s * 1000) / stepTimeMs));
  }
</script>

<div class="flex flex-col gap-1">
  <div class="grid grid-cols-[1fr_7rem] gap-2">
    <label class="select select-sm w-full">
      <span class="label w-10">{label}</span>
      <select
        value={value?.kind ?? ""}
        onchange={(e) => pick(e.currentTarget.value as TransitionKind | "")}>
        <option value="">None</option>
        {#each TRANSITIONS as t (t.kind)}
          <option value={t.kind}>{t.label}</option>
        {/each}
      </select>
    </label>
    {#if value}
      <label class="input input-sm w-full" title="{value.frames} frames">
        <span class="label">Secs</span>
        <input
          type="number"
          min="0"
          step="0.1"
          value={seconds}
          onchange={(e) => setSeconds(Number(e.currentTarget.value))} />
      </label>
    {/if}
  </div>

  {#if value && (option?.directions || option?.edge)}
    <div class="flex items-center gap-3">
      {#if option?.directions}
        <label class="select select-sm grow">
          <select bind:value={value.direction} aria-label="{label} direction">
            {#each option.directions as d (d.value)}
              <option value={d.value}>{d.label}</option>
            {/each}
          </select>
        </label>
      {/if}
      {#if option?.edge}
        <label class="ml-auto flex items-center gap-2 text-sm whitespace-nowrap">
          Soft edge
          <input
            type="range"
            class="range range-xs w-24"
            min="0"
            max="1"
            step="0.05"
            bind:value={value.softness} />
        </label>
      {/if}
    </div>
  {/if}
</div>
