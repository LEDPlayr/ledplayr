<script lang="ts">
  import type { Palette } from "#lib/effects2d.js";

  import { normalizePalette } from "#lib/effects2d.js";
  import { hexToRGB8, rgb8ToHex } from "#lib/utils.js";

  interface Props {
    palette: Palette;
  }

  let { palette = $bindable() }: Props = $props();

  // Always edit a fully-positioned, sorted copy so stop order in the list
  // matches stop order along the gradient, regardless of how the stops were
  // authored (e.g. loaded from an older clip with implicit even spacing).
  const stops = $derived(normalizePalette(palette));

  function addStop() {
    const last = stops[stops.length - 1];
    const position = last ? Math.min(1, last.position + 0.1) : 0;
    palette = [...stops, { color: { r: 255, g: 255, b: 255 }, position }];
  }

  function removeStop(index: number) {
    if (stops.length <= 2) return; // a palette needs at least two stops to interpolate between
    palette = stops.filter((_, i) => i !== index);
  }

  function setColor(index: number, hex: string) {
    palette = stops.map((s, i) => (i === index ? { ...s, color: hexToRGB8(hex) } : s));
  }

  function setPosition(index: number, position: number) {
    palette = stops.map((s, i) => (i === index ? { ...s, position } : s));
  }
</script>

<div class="flex flex-col gap-1">
  <span class="text-sm opacity-70">Palette</span>
  {#each stops as stop, index (index)}
    <div class="flex items-center gap-2">
      <input
        type="color"
        value={rgb8ToHex(stop.color)}
        onchange={(e) => setColor(index, e.currentTarget.value)}
        class="cursor-pointer" />
      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={stop.position}
        oninput={(e) => setPosition(index, parseFloat(e.currentTarget.value))}
        class="range range-sm grow" />
      <span class="w-12 text-right text-sm">{stop.position.toFixed(2)}</span>
      <button
        class="btn btn-ghost btn-xs"
        aria-label="Remove stop"
        disabled={stops.length <= 2}
        onclick={() => removeStop(index)}>
        ✕
      </button>
    </div>
  {/each}
  <button class="btn btn-ghost btn-xs w-fit" onclick={addStop}>+ Add stop</button>
</div>
