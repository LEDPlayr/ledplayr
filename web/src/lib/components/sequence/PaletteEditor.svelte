<script lang="ts">
  import type { Palette } from "#lib/effects2d.js";

  import PhArrowFatDownDuotone from "~icons/ph/arrow-fat-down-duotone";
  import PhArrowFatUpDuotone from "~icons/ph/arrow-fat-up-duotone";
  import PhPlusCircleDuotone from "~icons/ph/plus-circle-duotone";
  import PhXBold from "~icons/ph/x-bold";

  import { normalizePalette } from "#lib/effects2d.js";
  import {
    addStop,
    clampPosition,
    paletteCss,
    setPosition,
    spaceEvenly,
    swapColors,
  } from "#lib/paletteEdit.js";
  import { hexToRGB8, rgb8ToHex } from "#lib/utils.js";

  interface Props {
    palette: Palette;
  }

  let { palette = $bindable() }: Props = $props();

  // Every stop has a position, in order along the gradient, whatever was saved. Stops
  // can't be dragged past each other, so a row is always the same stop.
  const stops = $derived(normalizePalette(palette));

  function removeStop(index: number) {
    if (stops.length <= 2) return; // a palette needs at least two stops to interpolate between
    palette = stops.filter((_, i) => i !== index);
  }

  function setColor(index: number, hex: string) {
    palette = stops.map((s, i) => (i === index ? { ...s, color: hexToRGB8(hex) } : s));
  }

  function slide(index: number, input: HTMLInputElement) {
    const position = clampPosition(stops, index, parseFloat(input.value));
    // Held at the neighbour, even when the pointer goes past it
    input.value = String(position);
    palette = setPosition(stops, index, position);
  }
</script>

<div class="flex flex-col gap-1">
  <div class="flex items-center justify-between">
    <span class="text-sm opacity-70">Palette</span>
    <button
      class="btn btn-ghost btn-xs"
      onclick={() => (palette = spaceEvenly(stops))}
      title="Spread the colours out evenly, in the same order">
      Space evenly
    </button>
  </div>
  <div
    class="border-base-300 h-3 rounded-sm border"
    style="background: {paletteCss(stops)};"
    aria-hidden="true">
  </div>
  {#each stops as stop, index (index)}
    <div class="flex items-center gap-1">
      <input
        type="color"
        value={rgb8ToHex(stop.color)}
        onchange={(e) => setColor(index, e.currentTarget.value)}
        aria-label="Colour {index + 1}"
        class="cursor-pointer" />
      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={stop.position}
        oninput={(e) => slide(index, e.currentTarget)}
        aria-label="Where colour {index + 1} is"
        class="range range-sm mx-1 grow" />
      <span class="w-10 text-right text-sm">{stop.position.toFixed(2)}</span>
      <button
        class="btn btn-ghost btn-xs btn-square"
        aria-label="Swap with the colour before"
        disabled={index === 0}
        onclick={() => (palette = swapColors(stops, index, index - 1))}>
        <PhArrowFatUpDuotone />
      </button>
      <button
        class="btn btn-ghost btn-xs btn-square"
        aria-label="Swap with the colour after"
        disabled={index === stops.length - 1}
        onclick={() => (palette = swapColors(stops, index, index + 1))}>
        <PhArrowFatDownDuotone />
      </button>
      <button
        class="btn btn-ghost btn-xs btn-square"
        aria-label="Remove colour {index + 1}"
        disabled={stops.length <= 2}
        onclick={() => removeStop(index)}>
        <PhXBold />
      </button>
    </div>
  {/each}
  <button class="btn btn-ghost btn-xs w-fit" onclick={() => (palette = addStop(stops))}>
    <PhPlusCircleDuotone /> Add stop
  </button>
</div>
