<script lang="ts">
  import type { Layout, Mesh, Model } from "#lib/client/index.js";
  import type { Point } from "#lib/shapes/path.js";
  import type { Shape } from "#lib/shapes/shape.js";

  import PhCheckFatDuotone from "~icons/ph/check-fat-duotone";
  import PhCopyDuotone from "~icons/ph/copy-duotone";
  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
  import PhPencilLineDuotone from "~icons/ph/pencil-line-duotone";
  import PhPlusCircleDuotone from "~icons/ph/plus-circle-duotone";
  import PhShapesDuotone from "~icons/ph/shapes-duotone";

  import { Canvas } from "@threlte/core";
  import { onMount, tick } from "svelte";

  import { loadLayout, loadMeshes } from "#lib/api.js";
  import { ask, guardLeaving } from "#lib/ask.svelte.js";
  import DeleteModel from "#lib/components/layout/DeleteModel.svelte";
  import DrawingEditor from "#lib/components/layout/DrawingEditor.svelte";
  import GroupEditor from "#lib/components/layout/GroupEditor.svelte";
  import GroupList from "#lib/components/layout/GroupList.svelte";
  import LayoutView from "#lib/components/layout/LayoutView.svelte";
  import MeshSettings from "#lib/components/layout/MeshSettings.svelte";
  import ModelList from "#lib/components/layout/ModelList.svelte";
  import ModelWiring from "#lib/components/layout/ModelWiring.svelte";
  import PlacementControls from "#lib/components/layout/PlacementControls.svelte";
  import RebuiltComparison from "#lib/components/layout/RebuiltComparison.svelte";
  import ShapeSettings from "#lib/components/layout/ShapeSettings.svelte";
  import ViewTools from "#lib/components/layout/ViewTools.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import UndoRedo from "#lib/components/UndoRedo.svelte";
  import { submodelNodes } from "#lib/layout.js";
  import { LayoutEditor } from "#lib/layoutEditor.svelte.js";
  import { outOfDateSequences } from "#lib/rebake.js";
  import { recognise } from "#lib/shapes/recognise.js";
  import { generate, PRESETS, shapeOf } from "#lib/shapes/shape.js";
  import { historyKey, isTyping } from "#lib/shortcuts.js";
  import { extendPath, newLine, pathOf, tracedLine } from "#lib/tracing.js";
  import { notify } from "#lib/utils.js";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";

  let editor: LayoutEditor | undefined = $state.raw();
  let meshes: Mesh[] = $state([]);
  let view: ReturnType<typeof LayoutView> | undefined = $state();

  let selectedId: string | undefined = $state();
  let chosenMode = $state<"translate" | "rotate" | "shape">("translate");
  let snap = $state(false);
  let showOrder = $state(false);
  let outOfDate = $state(0);
  let saving = $state(false);
  /** Drag points on to the house. Off to start with, as new shapes are in front of it. */
  let stick = $state(false);

  const selected = $derived(editor?.model(selectedId));

  // Undo or redo can take away the model that's selected
  $effect(() => {
    if (selectedId && editor && !editor.model(selectedId)) selectedId = undefined;
  });

  /** The group being edited. Clicking models adds them to it, instead of selecting them. */
  let groupId: string | undefined = $state();
  const group = $derived(editor?.group(groupId));
  const members = $derived.by(() => {
    const lights: Record<string, "all" | number[]> = {};
    for (const member of group?.members ?? []) {
      const model = editor?.model(member.model_id);
      const before = lights[member.model_id];
      if (!model || before === "all") continue;
      if (member.kind === "model") {
        lights[model.id] = "all";
        continue;
      }
      const submodel = model.submodels.find((s) => s.id === member.submodel_id);
      if (submodel) lights[model.id] = [...(before ?? []), ...submodelNodes(model, submodel)];
    }
    return lights;
  });

  // Choosing a model, however it's done, finishes with the group
  $effect(() => {
    if (selectedId) groupId = undefined;
  });

  function chooseGroup(id: string | undefined) {
    groupId = id;
    if (id) selectedId = undefined;
  }

  const shape = $derived(selected && shapeOf(selected));
  // Only some models have a shape to change
  const mode = $derived(chosenMode === "shape" && !shape ? "translate" : chosenMode);
  const drawing = $derived(mode === "shape" && shape?.type === "drawing" ? shape : undefined);
  let paper: ReturnType<typeof DrawingEditor> | undefined = $state();
  let highlighted: number[] = $state.raw([]);
  async function readMeshes() {
    meshes = (await loadMeshes()) ?? [];
  }

  onMount(async () => {
    await readMeshes();
    const layout = await loadLayout();
    if (layout) editor = new LayoutEditor(layout);

    // Links from other pages can choose a model
    const linked = page.url.searchParams.get("model");
    if (linked && editor?.model(linked)) {
      selectedId = linked;
      await tick();
      view?.focus(linked);
    }
  });

  guardLeaving(() => !!editor?.dirty, "Leave without saving your changes to the layout?");

  async function save() {
    if (!editor || saving) return;
    saving = true;
    const error = await editor.save();
    saving = false;
    if (error) {
      notify(error, "error", 8000);
      return;
    }
    notify("Layout saved", "success");
    outOfDate = (await outOfDateSequences()).length;
  }

  /** Points being clicked on the house, in world space, and the line they carry on */
  let tracing: { modelId?: string; points: Point[] } | undefined = $state.raw();
  const traced = $derived(
    tracing && tracedLine(editor?.model(tracing.modelId), tracing.points),
  );

  function startTracing(modelId?: string) {
    tracing = { modelId, points: [] };
    groupId = undefined;
    if (!modelId) selectedId = undefined;
  }

  async function finishTracing() {
    if (!editor || !tracing) return;
    const { modelId, points } = tracing;
    const model = editor.model(modelId);
    const path = pathOf(model);
    if (model && path) {
      // More of the same, with the lights the same distance apart
      if (points.length > 0 && (await reshape(extendPath(model, path, points)))) {
        tracing = undefined;
        stick = true;
      }
      return;
    }
    const line = newLine(points);
    if (!line) return;
    selectedId = editor.add("Traced line", line.shape, line.position);
    chosenMode = "shape";
    tracing = undefined;
    stick = true;
  }

  const removeTraced = () => {
    if (tracing) tracing = { ...tracing, points: tracing.points.slice(0, -1) };
  };
  const canFinish = $derived(tracing && tracing.points.length >= (tracing.modelId ? 1 : 2));

  function add(preset: (typeof PRESETS)[number]) {
    if (!editor) return;
    const { nodes } = generate(preset.shape);
    const height = Math.max(...nodes.map((n) => n[1]));
    const depth = Math.max(...nodes.map((n) => n[2]));
    // Flat shapes still need a little room in front of a wall
    const [x, y, z] = view?.emptySpot(Math.max(0.1, depth * 1.5)) ?? [0, 0, 0];
    selectedId = editor.add(preset.name, preset.shape, [x, y - height / 2, z]);
    chosenMode = "shape";
  }

  // A model that's just been rebuilt, to compare with how it was
  let rebuilt: { before: Layout; model: Model } | undefined = $state.raw();
  let rebuilding = $state(false);
  const comparing = $derived(
    rebuilt && selected && shape && rebuilt.model.id === selected.id
      ? rebuilt.model
      : undefined,
  );

  async function rebuild() {
    if (!editor || !selected || rebuilding) return;
    const model = selected;
    rebuilding = true;
    // It can take a second or two, so let the button change first
    await new Promise((done) => setTimeout(done, 50));
    const found = recognise(model);
    rebuilding = false;
    // Something else could have been chosen in the meantime
    if (editor.model(selectedId) !== model) return;
    if (!found) {
      notify(`${model.name} doesn't look like any of the shapes`, "error");
      return;
    }
    rebuilt = { before: editor.current, model };
    editor.rebuild(model.id, found.shape, found.placement);
    chosenMode = "shape";
    view?.focus(model.id);
  }

  /** Returns whether it was changed, as the user may be asked first */
  async function reshape(next: Shape): Promise<boolean> {
    if (!editor || !selected) return false;
    const { submodels, controllers: split } = editor.effectsOf(selected.id, next);
    const warnings = [
      submodels.length > 0 &&
        `These submodels won't cover the same lights as before: ${submodels.join(", ")}. They'll keep the ones that still exist.`,
      split.length > 0 &&
        `This model is wired in parts, so check its wiring on ${split.join(", ")} afterwards.`,
    ].filter((w) => w !== false);
    if (
      warnings.length > 0 &&
      !(await ask({
        message: "Change it anyway?",
        detail: warnings.join(" "),
        yes: "Change it",
      }))
    )
      return false;
    editor.reshape(selected.id, next);
    return true;
  }

  function onkeydown(e: KeyboardEvent) {
    if (!editor || isTyping(e)) return;

    const key = e.key.toLowerCase();
    if (tracing) {
      if (key === "enter") finishTracing();
      else if (key === "escape") tracing = undefined;
      else if (key === "backspace" || ((e.ctrlKey || e.metaKey) && key === "z")) removeTraced();
      else return;
      e.preventDefault();
      return;
    }
    const action = historyKey(e);
    if (action) {
      if (action === "undo") editor.undo();
      else if (action === "redo") editor.redo();
      else save();
      e.preventDefault();
    } else if (key === "escape") {
      if (groupId) groupId = undefined;
      else selectedId = undefined;
    }
  }
</script>

<svelte:window {onkeydown} />

<svelte:head>
  <title>LEDPlayr: Layout & Groups</title>
</svelte:head>

<div class="flex grow flex-col gap-4 p-5">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h1 class="text-2xl">Layout & Groups</h1>

    {#if editor}
      <div class="flex flex-wrap items-center gap-2">
        {#if editor.dirty}
          <span class="badge badge-warning badge-sm">Not saved</span>
        {/if}
        <div class="dropdown dropdown-end">
          <button class="btn btn-sm">
            <PhPlusCircleDuotone />
            Add
          </button>
          <ul
            class="dropdown-content menu menu-sm bg-base-200 rounded-box z-10 w-40 gap-1 shadow-lg">
            {#each PRESETS as preset (preset.name)}
              <li>
                <button
                  onclick={(e) => {
                    e.currentTarget.blur();
                    add(preset);
                  }}>
                  {preset.name}
                </button>
              </li>
            {/each}
          </ul>
        </div>
        <UndoRedo
          canUndo={editor.canUndo}
          canRedo={editor.canRedo}
          onUndo={() => editor?.undo()}
          onRedo={() => editor?.redo()} />
        <button
          class="btn btn-primary btn-sm"
          disabled={!editor.dirty || saving}
          onclick={save}>
          <PhFloppyDiskDuotone />
          Save
        </button>
      </div>
    {/if}
  </div>

  {#if outOfDate > 0}
    <div role="alert" class="alert alert-info alert-soft">
      <span>
        {outOfDate === 1 ? "1 sequence was" : `${outOfDate} sequences were`} baked with an older layout.
        <a class="link" href={resolve("/sequences")}>Bake again</a>
      </span>
    </div>
  {/if}

  {#if editor}
    <div class="grid grid-cols-1 gap-4 @7xl:grid-cols-[1fr_20rem]">
      <!-- Stays in view while scrolling through the settings -->
      <div
        class={[
          "flex min-w-0 flex-col gap-4",
          !drawing && "@7xl:sticky @7xl:top-4 @7xl:self-start",
        ]}>
        <Panel title="View">
          {#snippet headerRight()}
            <ViewTools
              {tracing}
              canFinish={!!canFinish}
              onRemoveLast={removeTraced}
              onCancel={() => (tracing = undefined)}
              onFinish={finishTracing}
              canTrace={meshes.length > 0}
              onTrace={() => startTracing()}
              {mode}
              onMode={(m) => (chosenMode = m)}
              hasShape={!!shape}
              bind:snap
              bind:showOrder
              bind:stick
              canStick={mode === "shape" &&
                (shape?.type === "path" || shape?.type === "drops") &&
                meshes.length > 0}
              selected={!!selected}
              onZoom={() => view?.focus(selectedId)} />
          {/snippet}

          <div
            class={[
              "touch-none overflow-hidden rounded-lg bg-neutral-900",
              drawing ? "h-[38vh] min-h-60" : "h-[65vh] min-h-80",
            ]}>
            <Canvas>
              <LayoutView
                layout={editor.current}
                {meshes}
                bind:selectedId
                {mode}
                {snap}
                {showOrder}
                ghost={comparing}
                tracing={traced}
                onTrace={(point) => {
                  if (tracing) tracing = { ...tracing, points: [...tracing.points, point] };
                }}
                {stick}
                highlighted={drawing ? highlighted : []}
                {members}
                onPickModel={group ? (id) => editor?.toggleModel(group.id, id) : undefined}
                onPickLight={(id, light) => {
                  if (id === selectedId) paper?.show(light);
                }}
                onPlace={(id, placement) => editor?.place(id, placement)}
                onReshape={(id, next, amend) => editor?.reshape(id, next, amend)}
                bind:this={view} />
            </Canvas>
          </div>
          <p class="mt-2 text-xs opacity-60">
            {#if tracing}
              Click along the house to add points, then Finish or press Enter. Backspace removes
              the last one. Drag to look around.
            {:else if showOrder}
              The first light on each model has a white square behind it. Data runs from blue to
              yellow, and white lines show where it goes on to the next model.
            {:else if group}
              Click a model to add it to {group.name}, or to take it out. Its lights are blue.
              Press Escape when you've finished.
            {:else if drawing}
              Click a light to find it on the paper. Drag to look around.
            {:else if mode === "shape"}
              Drag the blue handles to change the shape. Dragging anywhere else looks around.
            {:else}
              Click a model to select it. Drag to look around, right-click and drag to move
              sideways, and scroll to zoom.
            {/if}
          </p>
        </Panel>

        {#if drawing}
          {#key selectedId}
            <DrawingEditor {drawing} bind:highlighted onChange={reshape} bind:this={paper} />
          {/key}
        {/if}
      </div>

      <div class="flex flex-col gap-4">
        {#if selected}
          <Panel title="Selected">
            {#key selected.id}
              <div class="flex flex-col gap-3">
                <label class="input input-sm w-full">
                  <span class="label">Name</span>
                  <input
                    type="text"
                    value={selected.name}
                    onchange={(e) => {
                      editor?.rename(selected.id, e.currentTarget.value);
                      e.currentTarget.value = editor?.model(selected.id)?.name ?? "";
                    }} />
                </label>

                <PlacementControls {editor} model={selected} />

                {#if !shape}
                  <button
                    class="btn btn-sm"
                    title="Replace its lights with a shape you can change"
                    disabled={rebuilding}
                    onclick={rebuild}>
                    <PhShapesDuotone />
                    {rebuilding ? "Working it out…" : "Rebuild as a shape"}
                  </button>
                {/if}

                <ModelWiring {editor} model={selected} />

                <div class="grid grid-cols-2 gap-2">
                  <button
                    class="btn btn-sm"
                    onclick={() => {
                      selectedId = editor?.duplicate(selected.id);
                    }}>
                    <PhCopyDuotone />
                    Duplicate
                  </button>
                  <DeleteModel
                    layout={editor.current}
                    model={selected}
                    onDelete={() => {
                      editor?.remove(selected.id);
                      selectedId = undefined;
                    }} />
                </div>
              </div>
            {/key}
          </Panel>
        {/if}

        {#if group}
          <Panel title="Group">
            {#snippet headerRight()}
              <button class="btn btn-xs" onclick={() => chooseGroup(undefined)}>
                <PhCheckFatDuotone />
                Done
              </button>
            {/snippet}
            <GroupEditor
              layout={editor.current}
              {group}
              onRename={(name) => editor?.renameGroup(group.id, name)}
              onMembers={(next) => editor?.setMembers(group.id, next)}
              onDelete={() => {
                editor?.removeGroup(group.id);
                groupId = undefined;
              }} />
          </Panel>
        {/if}

        {#if shape}
          <Panel title="Shape">
            {#if comparing && selected}
              <RebuiltComparison
                before={comparing}
                after={selected}
                onKeep={() => (rebuilt = undefined)}
                onGoBack={() => {
                  if (rebuilt) editor?.undoTo(rebuilt.before);
                  rebuilt = undefined;
                }} />
            {/if}
            {#if shape.type === "path" && meshes.length > 0}
              <button
                class="btn btn-sm mb-3 w-full"
                disabled={!!tracing}
                onclick={() => startTracing(selected?.id)}>
                <PhPencilLineDuotone />
                Trace more from the last point
              </button>
            {/if}
            {#key selectedId}
              <ShapeSettings {shape} onChange={reshape} />
            {/key}
          </Panel>
        {/if}

        <Panel title="Models">
          <ModelList
            layout={editor.current}
            bind:selectedId
            {group}
            {members}
            onToggle={(id) => group && editor?.toggleModel(group.id, id)} />
        </Panel>

        <Panel title="Groups">
          {#snippet headerRight()}
            <button
              class="btn btn-xs"
              onclick={() => {
                const first = selectedId
                  ? [{ kind: "model" as const, model_id: selectedId }]
                  : [];
                chooseGroup(editor?.addGroup(first));
              }}>
              <PhPlusCircleDuotone />
              New group
            </button>
          {/snippet}
          <GroupList groups={editor.current.groups} {groupId} onChoose={chooseGroup} />
        </Panel>

        <Panel title="Meshes" collapsible open={meshes.length === 0}>
          <MeshSettings {meshes} onChange={readMeshes} />
        </Panel>
      </div>
    </div>
  {/if}
</div>
