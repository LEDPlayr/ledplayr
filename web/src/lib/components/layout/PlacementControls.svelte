<!-- Where a model is, which way it's turned, and resizing it -->
<script lang="ts">
  import type { Model } from "#lib/client/index.js";
  import type { LayoutEditor } from "#lib/layoutEditor.svelte.js";

  import { MathUtils } from "three";

  let { editor, model }: { editor: LayoutEditor; model: Model } = $props();

  type Part = "position" | "rotation";
  const AXES = ["X", "Y", "Z"];
  const PARTS = [
    { part: "position", title: "Position (m)", step: 0.01 },
    { part: "rotation", title: "Turned (°)", step: 1 },
  ] as const;

  let resizePercent = $state(100);

  function display(part: Part, axis: number): string {
    const value = model.placement[part][axis] ?? 0;
    const shown = part === "rotation" ? MathUtils.radToDeg(value).toFixed(1) : value.toFixed(3);
    return String(Number(shown));
  }

  function setPlacement(part: Part, axis: number, input: HTMLInputElement) {
    const value = input.valueAsNumber;
    if (Number.isFinite(value)) {
      const changed: [number, number, number] = [...model.placement[part]];
      changed[axis] = part === "rotation" ? MathUtils.degToRad(value) : value;
      editor.place(model.id, { ...model.placement, [part]: changed });
    }
    input.value = display(part, axis);
  }

  function resize() {
    editor.resize(model.id, resizePercent / 100);
    resizePercent = 100;
  }
</script>

{#each PARTS as { part, title, step } (part)}
  <fieldset class="fieldset">
    <legend class="fieldset-legend">{title}</legend>
    <div class="grid grid-cols-3 gap-2">
      {#each AXES as axis, i (axis)}
        <label class="input input-sm">
          <span class="opacity-60">{axis}</span>
          <input
            type="number"
            {step}
            aria-label={`${title} ${axis}`}
            value={display(part, i)}
            onchange={(e) => setPlacement(part, i, e.currentTarget)} />
        </label>
      {/each}
    </div>
  </fieldset>
{/each}

<div class="join">
  <label class="input input-sm join-item grow">
    <span class="label">Resize (%)</span>
    <input type="number" min="1" step="1" bind:value={resizePercent} />
  </label>
  <button
    class="btn btn-sm join-item"
    disabled={!(resizePercent > 0) || resizePercent === 100}
    onclick={resize}>
    Apply
  </button>
</div>
