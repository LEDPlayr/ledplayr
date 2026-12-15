<script lang="ts">
  import type { Pattern, Sequence } from "#lib/client/index.js";

  import { untrack } from "svelte";

  import { hexToRGB8, rgb8ToHex } from "#lib/utils.js";
  import PatternPicker from "./PatternPicker.svelte";

  /** Chooses what to show on a model while testing. */
  interface Props {
    sequence: Sequence | undefined;
    onChange: (sequence: Sequence | undefined) => void;
  }
  const { sequence, onChange }: Props = $props();

  const TYPES = {
    off: "Off",
    solid: "Solid",
    chase: "Chase",
    pattern: "Pattern",
    moving_pattern: "Moving",
  };
  type Type = keyof typeof TYPES;

  const type: Type = $derived.by(() => {
    if (!sequence) return "off";
    if ("solid" in sequence) return "solid";
    if ("chase" in sequence) return "chase";
    return "moving_pattern" in sequence ? "moving_pattern" : "pattern";
  });

  // Settings are remembered when switching type. Give this component a new
  // `{#key}` to start again for a different model.
  const initial = untrack(() => sequence);
  let color = $state(
    initial && "solid" in initial
      ? rgb8ToHex(initial.solid)
      : initial && "chase" in initial
        ? rgb8ToHex(initial.chase.color)
        : "#ff0000",
  );
  let width = $state(initial && "chase" in initial ? initial.chase.width : 3);
  let pattern: Pattern = $state(
    initial && "pattern" in initial
      ? initial.pattern
      : initial && "moving_pattern" in initial
        ? initial.moving_pattern
        : "rainbow",
  );

  function change(next: Type = type) {
    switch (next) {
      case "off":
        return onChange(undefined);
      case "solid":
        return onChange({ solid: hexToRGB8(color) });
      case "chase":
        return onChange({
          chase: { color: hexToRGB8(color), width: Math.max(1, Math.floor(width || 1)) },
        });
      case "pattern":
        return onChange({ pattern });
      case "moving_pattern":
        return onChange({ moving_pattern: pattern });
    }
  }
</script>

<div class="flex flex-col gap-3">
  <div class="join w-full">
    {#each Object.entries(TYPES) as [value, label] (value)}
      <button
        class="btn btn-xs join-item grow"
        class:btn-active={type === value}
        aria-pressed={type === value}
        onclick={() => change(value as Type)}>
        {label}
      </button>
    {/each}
  </div>

  {#if type === "solid" || type === "chase"}
    <label class="input input-sm w-full cursor-pointer">
      <span class="label">Colour</span>
      <input type="color" bind:value={color} oninput={() => change()} />
    </label>
  {/if}

  {#if type === "chase"}
    <label class="input input-sm w-full">
      <span class="label">Lights lit</span>
      <input type="number" min="1" step="1" bind:value={width} oninput={() => change()} />
    </label>
  {/if}

  {#if type === "pattern" || type === "moving_pattern"}
    <PatternPicker bind:pattern onChange={() => change()} />
  {/if}
</div>
