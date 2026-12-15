<script lang="ts">
  import type { Layout } from "#lib/client/index.js";
  import type { BlendMode, Layer, LayerTarget } from "#lib/sequenceProject.js";

  import PhArrowFatDownDuotone from "~icons/ph/arrow-fat-down-duotone";
  import PhArrowFatUpDuotone from "~icons/ph/arrow-fat-up-duotone";
  import PhGearDuotone from "~icons/ph/gear-duotone";
  import PhPlusCircleDuotone from "~icons/ph/plus-circle-duotone";
  import PhStackPlusDuotone from "~icons/ph/stack-plus-duotone";

  import Delete from "#lib/components/Delete.svelte";
  import { ROW_HEIGHT_PX } from "#lib/timelinePointer.svelte.js";

  /** A layer's row in the timeline's left column, with its settings in a popover */
  interface Props {
    layer: Layer;
    /** Where it is in the stack, and how many layers there are */
    index: number;
    count: number;
    layout: Layout;
    /** Where pasted clips go */
    active: boolean;
    onAddClip: () => void;
    onMove: (direction: -1 | 1) => void;
    onRemove: () => void;
    onDuplicate: () => void;
  }
  let {
    layer = $bindable(),
    index,
    count,
    layout,
    active,
    onAddClip,
    onMove,
    onRemove,
    onDuplicate,
  }: Props = $props();

  const BLEND_MODES: BlendMode[] = ["normal", "screen", "darken", "lighten", "multiply", "add"];

  /** A short, single-line summary of what a layer targets, for its compact
   * row - the full editable form lives in that row's gear-icon popover. */
  function layerSummary(layer: Layer): string {
    const t = layer.target;
    if (t.type === "all") return "Everything";
    if (t.type === "group") {
      const group = layout.groups.find((g) => g.id === t.group_id);
      return `${group?.name ?? "(choose a group)"} (group)`;
    }
    const model = layout.models.find((m) => m.id === t.model_id);
    const name = model?.name ?? "(choose a model)";
    if (t.type === "model") return name;
    const submodel = model?.submodels.find((s) => s.id === t.submodel_id);
    return `${name} / ${submodel?.name ?? "(choose a submodel)"}`;
  }

  function setTargetType(layer: Layer, type: LayerTarget["type"]) {
    if (type === "all") {
      layer.target = { type: "all" };
    } else if (type === "model") {
      layer.target = { type: "model", model_id: layout.models[0]?.id ?? "" };
    } else if (type === "group") {
      layer.target = { type: "group", group_id: layout.groups[0]?.id ?? "" };
    } else {
      const model = modelsWithSubmodels[0];
      layer.target = {
        type: "submodel",
        model_id: model?.id ?? "",
        submodel_id: model?.submodels[0]?.id ?? "",
      };
    }
  }

  const modelsWithSubmodels = $derived(layout.models.filter((m) => m.submodels.length > 0));

  function submodelsOf(modelId: string) {
    return layout.models.find((m) => m.id === modelId)?.submodels ?? [];
  }

  function setSubmodelModel(layer: Layer, modelId: string) {
    if (layer.target.type !== "submodel") return;
    layer.target.model_id = modelId;
    layer.target.submodel_id = submodelsOf(modelId)[0]?.id ?? "";
  }

  function duplicate() {
    document.getElementById(`layer-popover-${layer.id}`)?.hidePopover();
    onDuplicate();
  }
</script>

<div
  class="border-base-300 flex items-center gap-1 border-b px-2 text-xs"
  class:bg-base-100={!active}
  class:bg-base-200={active}
  style="height: {ROW_HEIGHT_PX}px;">
  <span class="grow truncate" title={layerSummary(layer)}>
    {layerSummary(layer)}
  </span>
  <button
    popovertarget="layer-popover-{layer.id}"
    style="anchor-name:--layer-anchor-{layer.id}"
    class="btn btn-ghost btn-xs btn-square"
    aria-label="Edit layer">
    <PhGearDuotone />
  </button>
  <button
    class="btn btn-ghost btn-xs btn-square"
    aria-label="Add clip ({layer.clips.length} so far)"
    onclick={() => onAddClip()}>
    <PhPlusCircleDuotone />
  </button>
  <button
    class="btn btn-ghost btn-xs btn-square max-sm:hidden"
    aria-label="Move layer up"
    disabled={index === 0}
    onclick={() => onMove(-1)}>
    <PhArrowFatUpDuotone />
  </button>
  <button
    class="btn btn-ghost btn-xs btn-square max-sm:hidden"
    aria-label="Move layer down"
    disabled={index === count - 1}
    onclick={() => onMove(1)}>
    <PhArrowFatDownDuotone />
  </button>
  <!-- Undo brings it back, so it doesn't ask -->
  <Delete
    confirm={false}
    dense
    size="xs"
    showText={false}
    aria-label="Delete layer"
    class="max-sm:hidden"
    ondelete={() => onRemove()} />
</div>

<!-- Anchored to the gear button above via CSS anchor positioning (the
     same native-popover pattern PatternPicker.svelte already uses) -
     this is where all the "heavy" editing controls live, so the row
     itself never has to grow to fit them.

     Deliberately no `display`-affecting utility (flex, etc.) on this
     `[popover]` element itself: the browser's UA stylesheet hides a
     closed popover via `[popover] { display: none }`, and a Tailwind
     utility class of equal specificity loaded later in the cascade
     can win that fight, leaving the "closed" popover still laid out
     in-flow (and able to intercept clicks on whatever's below it,
     e.g. the Add layer button) even though it's invisible. All
     layout classes live on the inner wrapper instead, which is only
     ever rendered while its ancestor popover is actually open. -->
<div
  popover
  id="layer-popover-{layer.id}"
  class="dropdown rounded-box bg-base-100 border-base-300 w-72 max-w-[calc(100vw-1rem)] border p-3 text-sm shadow-sm"
  style="position-anchor:--layer-anchor-{layer.id};">
  <div class="flex flex-col gap-2">
    <span class="font-semibold">Target</span>
    <select
      class="select select-sm"
      value={layer.target.type}
      onchange={(e) => setTargetType(layer, e.currentTarget.value as LayerTarget["type"])}>
      <option value="all">Everything</option>
      <option value="model">Model</option>
      <option value="group">Group</option>
      <option value="submodel">Submodel</option>
    </select>

    {#if layer.target.type === "model"}
      <select class="select select-sm" bind:value={layer.target.model_id}>
        {#each layout.models as m (m.id)}
          <option value={m.id}>{m.name}</option>
        {/each}
      </select>
    {:else if layer.target.type === "group"}
      <select class="select select-sm" bind:value={layer.target.group_id}>
        {#each layout.groups as g (g.id)}
          <option value={g.id}>{g.name}</option>
        {/each}
      </select>
    {:else if layer.target.type === "submodel"}
      <label class="flex flex-col gap-1">
        <span class="text-xs opacity-70">Model</span>
        <select
          class="select select-sm"
          value={layer.target.model_id}
          onchange={(e) => setSubmodelModel(layer, e.currentTarget.value)}>
          {#each modelsWithSubmodels as m (m.id)}
            <option value={m.id}>{m.name}</option>
          {/each}
        </select>
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-xs opacity-70">Submodel</span>
        <select class="select select-sm" bind:value={layer.target.submodel_id}>
          {#each submodelsOf(layer.target.model_id) as s (s.id)}
            <option value={s.id}>{s.name}</option>
          {/each}
        </select>
      </label>
    {/if}

    <div class="divider my-0"></div>

    <span class="font-semibold">Blend</span>
    <select class="select select-sm" bind:value={layer.blend_mode}>
      {#each BLEND_MODES as mode (mode)}
        <option value={mode}>{mode}</option>
      {/each}
    </select>
    <label class="flex items-center gap-2">
      <span class="text-xs opacity-70">Opacity</span>
      <input
        type="range"
        min="0"
        max="100"
        bind:value={layer.opacity}
        class="range range-sm grow" />
      <span class="w-10 text-right text-xs">{layer.opacity}%</span>
    </label>

    <button
      class="btn btn-sm"
      onclick={() => duplicate()}
      title="A copy of the layer and its clips, straight below it">
      <PhStackPlusDuotone /> Duplicate layer
    </button>

    <!-- On phones, the row only has room for the gear and adding a clip -->
    <div class="flex gap-1 sm:hidden">
      <button class="btn btn-sm grow" disabled={index === 0} onclick={() => onMove(-1)}>
        <PhArrowFatUpDuotone /> Up
      </button>
      <button class="btn btn-sm grow" disabled={index === count - 1} onclick={() => onMove(1)}>
        <PhArrowFatDownDuotone /> Down
      </button>
      <Delete confirm={false} text="Delete layer" class="grow" ondelete={() => onRemove()} />
    </div>
  </div>
</div>
