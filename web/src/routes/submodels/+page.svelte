<script lang="ts">
  import type { Layout, Submodel } from "#lib/client/index.js";
  import type { DisplayNode } from "#lib/layout.js";

  import { Canvas } from "@threlte/core";
  import { onMount } from "svelte";

  import { loadLayout } from "#lib/api.js";
  import Delete from "#lib/components/Delete.svelte";
  import Empty from "#lib/components/Empty.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import SubmodelPicker from "#lib/components/SubmodelPicker.svelte";
  import { strandOfEachLight, strandsWith, submodelNodes, updateLayout } from "#lib/layout.js";
  import { shapeOf, strandName } from "#lib/shapes/shape.js";
  import { STAGE } from "#lib/stage.js";
  import { newId, notify } from "#lib/utils.js";
  import { page } from "$app/state";

  let layout: Layout | undefined = $state.raw();

  let selectedModelId = $state("");
  const selectedModel = $derived(layout?.models.find((m) => m.id === selectedModelId));
  // Only this model is shown, so its own positions and numbering will do
  const modelNodes: DisplayNode[] = $derived.by(() => {
    if (!selectedModel) return [];
    const strands = strandOfEachLight(selectedModel);
    return selectedModel.nodes.map(([x, y, z], node) => ({
      x,
      y,
      z,
      node,
      strand: strands[node],
    }));
  });

  // The submodel being created or edited. The picker and save controls stay
  // hidden until there is one.
  let editing: { id: string; name: string } | undefined = $state();
  let editingNodes: Set<number> = $state(new Set());
  let newSubmodelName = $state("");

  // Choosing whole strands means the submodel still covers them if the number of
  // lights in each one changes
  let byStrand = $state(false);
  const strand = $derived(strandName(selectedModel && shapeOf(selectedModel)));
  const editingStrands = $derived(
    selectedModel && byStrand ? new Set(strandsWith(selectedModel, editingNodes)) : undefined,
  );

  const otherSubmodelNodes = $derived(
    new Set(
      selectedModel?.submodels
        .filter((s) => s.id !== editing?.id)
        .flatMap((s) => submodelNodes(selectedModel, s)),
    ),
  );

  // The submodel pointed at in the list, shown in the picker
  let hoveredId: string | undefined = $state();
  const hoveredNodes = $derived.by(() => {
    const hovered = selectedModel?.submodels.find((s) => s.id === hoveredId);
    if (!selectedModel || !hovered || hovered.id === editing?.id) return new Set<number>();
    return new Set(submodelNodes(selectedModel, hovered));
  });
  const unused = $derived.by(() => {
    if (!selectedModel) return 0;
    const used = new Set(
      selectedModel.submodels.flatMap((s) => submodelNodes(selectedModel, s)),
    );
    return selectedModel.nodes.length - used.size;
  });

  let pickerMode: "orbit" | "select" = $state("orbit");
  // The rectangle being dragged takes lights away
  let dragRemoves = $state(false);
  let dragRect: { x: number; y: number; width: number; height: number } | undefined =
    $state(undefined);

  onMount(async () => {
    layout = await loadLayout();
    // The layout page links here with a model chosen
    const linked = page.url.searchParams.get("model");
    if (linked && layout?.models.some((m) => m.id === linked)) selectedModelId = linked;
  });

  function nodesOf(strands: Iterable<number>): number[] {
    if (!selectedModel) return [];
    return submodelNodes(selectedModel, { id: "", name: "", strands: [...strands] });
  }

  /** Extend a change made in the picker to whole strands */
  function setNodes(next: Set<number>) {
    if (!selectedModel || !editingStrands) {
      editingNodes = next;
      return;
    }
    const added = [...next].filter((n) => !editingNodes.has(n));
    const removed = [...editingNodes].filter((n) => !next.has(n));
    const strands = editingStrands
      .union(new Set(strandsWith(selectedModel, added)))
      .difference(new Set(strandsWith(selectedModel, removed)));
    editingNodes = new Set(nodesOf(strands));
  }

  function toggleStrand(index: number) {
    if (!editingStrands) return;
    const strands = editingStrands.symmetricDifference(new Set([index]));
    editingNodes = new Set(nodesOf(strands));
  }

  function setByStrand(value: boolean) {
    byStrand = value;
    if (value && selectedModel) {
      editingNodes = new Set(nodesOf(strandsWith(selectedModel, editingNodes)));
    }
  }

  function startNew() {
    if (!newSubmodelName.trim()) return;
    editing = { id: newId(), name: newSubmodelName.trim() };
    editingNodes = new Set();
    byStrand = (selectedModel?.strands.length ?? 0) > 1;
    newSubmodelName = "";
  }

  function edit(submodel: Submodel) {
    if (!selectedModel) return;
    editing = { id: submodel.id, name: submodel.name };
    byStrand = "strands" in submodel;
    editingNodes = new Set(submodelNodes(selectedModel, submodel));
  }

  function cancelEdit() {
    editing = undefined;
    editingNodes = new Set();
  }

  async function save() {
    if (!layout || !editing) return;

    const submodel: Submodel = editingStrands
      ? { ...editing, strands: [...editingStrands].sort((a, b) => a - b) }
      : { ...editing, nodes: [...editingNodes].sort((a, b) => a - b) };
    const saved = await updateLayout(layout, (draft) => {
      const submodels = draft.models.find((m) => m.id === selectedModelId)?.submodels;
      const existing = submodels?.findIndex((s) => s.id === submodel.id) ?? -1;
      if (existing >= 0) submodels?.splice(existing, 1, submodel);
      else submodels?.push(submodel);
    });
    if (!saved) return;

    layout = saved;
    notify("Submodel saved", "success");
    cancelEdit();
  }

  async function remove(submodel: Submodel) {
    if (!layout) return;

    const groups = layout.groups.filter((g) =>
      g.members.some((m) => m.kind === "submodel" && m.submodel_id === submodel.id),
    );
    if (groups.length > 0) {
      const names = groups.map((g) => g.name).join(", ");
      notify(`${submodel.name} is used by these groups: ${names}`, "error");
      return;
    }

    const saved = await updateLayout(layout, (draft) => {
      const model = draft.models.find((m) => m.id === selectedModelId);
      if (model) model.submodels = model.submodels.filter((s) => s.id !== submodel.id);
    });
    if (!saved) return;

    layout = saved;
    if (editing?.id === submodel.id) cancelEdit();
  }
</script>

<svelte:head>
  <title>LEDPlayr: Submodels</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Submodels</h1>

  <div class="grid grid-cols-1 gap-4 @5xl:grid-cols-[20rem_1fr]">
    <Panel title="Submodels">
      <div class="flex flex-col gap-3">
        <label class="select select-sm">
          <span class="label">Model</span>
          <select
            bind:value={selectedModelId}
            onchange={() => {
              cancelEdit();
            }}>
            <option value="">Choose a model</option>
            {#each layout?.models ?? [] as m (m.id)}
              <option value={m.id}>{m.name}</option>
            {/each}
          </select>
        </label>

        {#if selectedModel}
          <div class="flex flex-col gap-1">
            <span class="text-sm opacity-70">Submodels of {selectedModel.name}</span>
            {#if selectedModel.submodels.length === 0}
              <Empty>No submodels yet. Name one and press Start selecting.</Empty>
            {/if}
            {#each selectedModel.submodels as s (s.id)}
              <div class="flex items-center gap-2">
                <button
                  class="btn btn-ghost btn-xs grow justify-start"
                  class:btn-active={editing?.id === s.id}
                  onmouseenter={() => (hoveredId = s.id)}
                  onmouseleave={() => (hoveredId = undefined)}
                  onfocus={() => (hoveredId = s.id)}
                  onblur={() => (hoveredId = undefined)}
                  onclick={() => edit(s)}>
                  {s.name} ({submodelNodes(selectedModel, s).length} lights)
                </button>
                <Delete
                  size="xs"
                  dense
                  showText={false}
                  aria-label="Delete {s.name}"
                  ondelete={() => remove(s)} />
              </div>
            {/each}
          </div>

          <span class="text-xs opacity-60">
            {unused === 0
              ? "Every light is in a submodel"
              : `${unused} of ${selectedModel.nodes.length} lights aren't in a submodel`}
          </span>

          <div class="divider my-1"></div>

          {#if editing}
            <div class="flex flex-col gap-2">
              <span class="text-sm opacity-70">
                Editing <b>{editing.name}</b> ({editingNodes.size} lights selected)
              </span>
              <div class="join">
                <button
                  class="btn btn-sm join-item"
                  class:btn-active={pickerMode === "orbit"}
                  onclick={() => (pickerMode = "orbit")}>
                  Orbit
                </button>
                <button
                  class="btn btn-sm join-item"
                  class:btn-active={pickerMode === "select"}
                  onclick={() => (pickerMode = "select")}>
                  Select
                </button>
              </div>
              {#if selectedModel.strands.length > 1}
                <div class="join">
                  <button
                    class="btn btn-sm join-item"
                    class:btn-active={byStrand}
                    aria-pressed={byStrand}
                    onclick={() => setByStrand(true)}>
                    Whole {strand}s
                  </button>
                  <button
                    class="btn btn-sm join-item"
                    class:btn-active={!byStrand}
                    aria-pressed={!byStrand}
                    onclick={() => setByStrand(false)}>
                    Single lights
                  </button>
                </div>
              {/if}
              {#if editingStrands}
                <div class="flex max-h-40 flex-wrap gap-1 overflow-y-auto">
                  {#each selectedModel.strands as _, i (i)}
                    <button
                      class="btn btn-square btn-xs"
                      class:btn-primary={editingStrands.has(i)}
                      aria-pressed={editingStrands.has(i)}
                      aria-label={`${strand} ${i + 1}`}
                      onclick={() => toggleStrand(i)}>
                      {i + 1}
                    </button>
                  {/each}
                </div>
              {/if}
              <p class="text-xs opacity-60">
                {#if byStrand}
                  Choose {strand}s by number, or in Select mode, click one or drag a rectangle
                  over several, holding Alt to take them away. They stay chosen if you change
                  how many lights they have.
                {:else}
                  In Select mode, click a light to choose it, or drag a rectangle over several.
                  Hold Alt as you drag to take them away.
                {/if}
              </p>
              <button class="btn btn-ghost btn-sm" onclick={() => (editingNodes = new Set())}>
                Clear selection
              </button>
              <div class="flex gap-2">
                <button class="btn btn-primary btn-sm" onclick={save}>Save</button>
                <button class="btn btn-ghost btn-sm" onclick={cancelEdit}>Cancel</button>
              </div>
            </div>
          {:else}
            <label class="input input-sm">
              <span class="label">New Submodel</span>
              <input
                type="text"
                bind:value={newSubmodelName}
                onkeydown={(e) => e.key === "Enter" && startNew()} />
            </label>
            <button class="btn btn-sm" onclick={startNew}>Start selecting</button>
          {/if}
        {/if}
      </div>
    </Panel>

    <Panel title="Picker">
      <div class="relative h-[65vh] min-h-80 overflow-hidden rounded-lg bg-neutral-900">
        {#if selectedModel}
          <!-- A new view for each model, framing it, but the same one when editing starts -->
          {#key selectedModelId}
            <Canvas>
              <!-- Only for looking at until a submodel is being edited -->
              <SubmodelPicker
                nodes={modelNodes}
                bind:selected={
                  () => (editing ? editingNodes : new Set<number>()),
                  (next) => editing && setNodes(next)
                }
                {otherSubmodelNodes}
                highlighted={hoveredNodes}
                mode={editing ? pickerMode : "orbit"}
                bind:dragRect
                bind:removing={dragRemoves} />
            </Canvas>
          {/key}
          {#if dragRect}
            <div
              class="pointer-events-none fixed border-2 {dragRemoves
                ? 'border-error bg-error/20'
                : 'border-info bg-info/20'}"
              style="left: {dragRect.x}px; top: {dragRect.y}px; width: {dragRect.width}px; height: {dragRect.height}px;">
            </div>
          {/if}
          <div
            class="pointer-events-none absolute bottom-2 left-2 flex flex-wrap gap-3 rounded-sm bg-neutral-900/70 px-2 py-1 text-xs text-neutral-200">
            {#if editing}
              <span><span style:color={STAGE.selected}>●</span> {editing.name}</span>
            {/if}
            <span>
              <span style:color={STAGE.other}>●</span> In {editing ? "another" : "a"} submodel
            </span>
            <span><span style:color={STAGE.pointedAt}>●</span> Pointed at</span>
            <span><span style:color={STAGE.none}>●</span> In none</span>
          </div>
        {:else}
          <div class="flex h-full items-center justify-center text-neutral-400">
            Choose a model
          </div>
        {/if}
      </div>
    </Panel>
  </div>
</div>
