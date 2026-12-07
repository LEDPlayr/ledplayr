<script lang="ts">
  import type { Model, Submodel } from "#lib/client/index.js";
  import type { DisplayNode } from "#lib/displayMap.js";

  import { Canvas } from "@threlte/core";
  import { onMount } from "svelte";
  import * as THREE from "three";

  import {
    delSubmodel,
    getDisplay,
    listModels,
    listSubmodels,
    saveSubmodel,
  } from "#lib/client/index.js";
  import Panel from "#lib/components/Panel.svelte";
  import SubmodelPicker from "#lib/components/SubmodelPicker.svelte";
  import { parseDisplayMap } from "#lib/displayMap.js";
  import { nodesForModel } from "#lib/sequenceCompositor.js";
  import { notify } from "#lib/utils.js";

  let models: Model[] = $state([]);
  let displayNodes: DisplayNode[] = $state([]);
  let submodels: Submodel[] = $state([]);

  let selectedModelName = $state("");
  const selectedModel = $derived(models.find((m) => m.Name === selectedModelName));
  const modelNodes = $derived(selectedModel ? nodesForModel(selectedModel, displayNodes) : []);
  const submodelsForModel = $derived(submodels.filter((s) => s.model === selectedModelName));

  // The submodel currently being created/edited - `undefined` name means
  // "not editing anything yet", so the picker/save controls stay hidden
  // until the user starts a new submodel or opens an existing one.
  let editingName: string | undefined = $state(undefined);
  let editingNodes: Set<number> = $state(new Set());
  let newSubmodelName = $state("");

  const otherSubmodelNodes = $derived(
    new Set(submodelsForModel.filter((s) => s.name !== editingName).flatMap((s) => s.nodes)),
  );

  let pickerMode: "orbit" | "select" = $state("orbit");
  let dragRect: { x: number; y: number; width: number; height: number } | undefined =
    $state(undefined);

  onMount(async () => {
    await Promise.all([loadModels(), loadDisplay(), loadSubmodels()]);
  });

  const loadModels = async () => {
    const { data, error } = await listModels();
    if (data) models = data;
    if (error) notify(`${error.error}`, "error");
  };

  const loadDisplay = async () => {
    const { data, error } = await getDisplay();
    if (data) displayNodes = parseDisplayMap(data as string);
    if (error) notify(`${error.error}`, "error");
  };

  const loadSubmodels = async () => {
    const { data, error } = await listSubmodels();
    if (data) submodels = data;
    if (error) notify(`${error.error}`, "error");
  };

  function startNew() {
    if (!newSubmodelName.trim()) return;
    editingName = newSubmodelName.trim();
    editingNodes = new Set();
    newSubmodelName = "";
  }

  function edit(submodel: Submodel) {
    editingName = submodel.name;
    editingNodes = new Set(submodel.nodes);
  }

  function cancelEdit() {
    editingName = undefined;
    editingNodes = new Set();
  }

  async function save() {
    if (!selectedModelName || !editingName) return;

    const { error } = await saveSubmodel({
      path: { model: selectedModelName, name: editingName },
      body: { model: selectedModelName, name: editingName, nodes: [...editingNodes] },
    });

    if (error) {
      notify(`${error.error}`, "error");
      return;
    }

    notify("Submodel saved", "success");
    await loadSubmodels();
    cancelEdit();
  }

  async function remove(submodel: Submodel) {
    const { error } = await delSubmodel({
      path: { model: submodel.model, name: submodel.name },
    });

    if (error) {
      notify(`${error.error}`, "error");
      return;
    }

    await loadSubmodels();
    if (editingName === submodel.name) cancelEdit();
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
            bind:value={selectedModelName}
            onchange={() => {
              cancelEdit();
            }}>
            <option value="">Choose a model</option>
            {#each models as m (m.Name)}
              <option value={m.Name}>{m.Name}</option>
            {/each}
          </select>
        </label>

        {#if selectedModelName}
          <div class="flex flex-col gap-1">
            <span class="text-sm opacity-70">Submodels of {selectedModelName}</span>
            {#if submodelsForModel.length === 0}
              <span class="text-sm opacity-50">None yet</span>
            {/if}
            {#each submodelsForModel as s (s.name)}
              <div class="flex items-center gap-2">
                <button
                  class="btn btn-ghost btn-xs grow justify-start"
                  class:btn-active={editingName === s.name}
                  onclick={() => edit(s)}>
                  {s.name} ({s.nodes.length} nodes)
                </button>
                <button class="btn btn-ghost btn-xs" onclick={() => remove(s)}>Delete</button>
              </div>
            {/each}
          </div>

          <div class="divider my-1"></div>

          {#if editingName}
            <div class="flex flex-col gap-2">
              <span class="text-sm opacity-70">
                Editing <b>{editingName}</b> ({editingNodes.size} nodes selected)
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
        {#if selectedModel && editingName}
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
            {selectedModelName
              ? "Start or select a submodel to edit its nodes"
              : "Choose a model"}
          </div>
        {/if}
      </div>
    </Panel>
  </div>
</div>
