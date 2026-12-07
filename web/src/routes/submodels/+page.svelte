<script lang="ts">
  import type { Layout, Submodel } from "#lib/client/index.js";
  import type { DisplayNode } from "#lib/layout.js";

  import { Canvas } from "@threlte/core";
  import { onMount } from "svelte";
  import * as THREE from "three";

  import Panel from "#lib/components/Panel.svelte";
  import SubmodelPicker from "#lib/components/SubmodelPicker.svelte";
  import { loadLayout, submodelNodes, updateLayout } from "#lib/layout.js";
  import { newId, notify } from "#lib/utils.js";

  let layout: Layout | undefined = $state.raw();

  let selectedModelId = $state("");
  const selectedModel = $derived(layout?.models.find((m) => m.id === selectedModelId));
  // Only this model is shown, so its own positions and numbering will do
  const modelNodes: DisplayNode[] = $derived(
    selectedModel?.nodes.map(([x, y, z], node) => ({ x, y, z, node })) ?? [],
  );

  // The submodel being created or edited. The picker and save controls stay
  // hidden until there is one.
  let editing: { id: string; name: string } | undefined = $state();
  let editingNodes: Set<number> = $state(new Set());
  let newSubmodelName = $state("");

  const otherSubmodelNodes = $derived(
    new Set(
      selectedModel?.submodels
        .filter((s) => s.id !== editing?.id)
        .flatMap((s) => submodelNodes(selectedModel, s)),
    ),
  );

  let pickerMode: "orbit" | "select" = $state("orbit");
  let dragRect: { x: number; y: number; width: number; height: number } | undefined =
    $state(undefined);

  onMount(async () => {
    layout = await loadLayout();
  });

  function startNew() {
    if (!newSubmodelName.trim()) return;
    editing = { id: newId(), name: newSubmodelName.trim() };
    editingNodes = new Set();
    newSubmodelName = "";
  }

  function edit(submodel: Submodel) {
    if (!selectedModel) return;
    editing = { id: submodel.id, name: submodel.name };
    editingNodes = new Set(submodelNodes(selectedModel, submodel));
  }

  function cancelEdit() {
    editing = undefined;
    editingNodes = new Set();
  }

  async function save() {
    if (!layout || !editing) return;

    const submodel = { ...editing, nodes: [...editingNodes].sort((a, b) => a - b) };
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

<div class="flex h-screen flex-col gap-4 p-5">
  <h1 class="text-2xl">Submodels</h1>

  <div class="grid grid-cols-1 gap-4 lg:grid-cols-[20rem_1fr]">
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
              <span class="text-sm opacity-50">None yet</span>
            {/if}
            {#each selectedModel.submodels as s (s.id)}
              <div class="flex items-center gap-2">
                <button
                  class="btn btn-ghost btn-xs grow justify-start"
                  class:btn-active={editing?.id === s.id}
                  onclick={() => edit(s)}>
                  {s.name} ({submodelNodes(selectedModel, s).length} lights)
                </button>
                <button class="btn btn-ghost btn-xs" onclick={() => remove(s)}>Delete</button>
              </div>
            {/each}
          </div>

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
              <p class="text-xs opacity-60">
                Select mode: click a node to toggle it, or drag a rectangle to add every node
                inside it.
              </p>
              <button class="btn btn-ghost btn-sm" onclick={() => (editingNodes = new Set())}>
                Clear Selection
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
            <button class="btn btn-sm" onclick={startNew}>Start Selecting</button>
          {/if}
        {/if}
      </div>
    </Panel>

    <Panel title="Picker">
      <div class="relative min-h-120">
        {#if selectedModel && editing}
          <Canvas toneMapping={THREE.NoToneMapping}>
            <SubmodelPicker
              nodes={modelNodes}
              bind:selected={editingNodes}
              {otherSubmodelNodes}
              mode={pickerMode}
              bind:dragRect />
          </Canvas>
          {#if dragRect}
            <div
              class="border-info bg-info/20 pointer-events-none fixed border-2"
              style="left: {dragRect.x}px; top: {dragRect.y}px; width: {dragRect.width}px; height: {dragRect.height}px;">
            </div>
          {/if}
        {:else}
          <div class="flex h-full items-center justify-center opacity-50">
            {selectedModel ? "Start or select a submodel to edit its nodes" : "Choose a model"}
          </div>
        {/if}
      </div>
    </Panel>
  </div>
</div>
