<script lang="ts">
  import type { Controller, Mesh } from "#lib/client/index.js";

  import PhArrowClockwise from "~icons/ph/arrow-clockwise";
  import PhArrowCounterClockwise from "~icons/ph/arrow-counter-clockwise";
  import PhArrowsOutCardinal from "~icons/ph/arrows-out-cardinal";
  import PhCopyDuotone from "~icons/ph/copy-duotone";
  import PhCornersOut from "~icons/ph/corners-out";
  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
  import PhMagnetStraight from "~icons/ph/magnet-straight";
  import PhPath from "~icons/ph/path";
  import PhRepeat from "~icons/ph/repeat";

  import { Canvas } from "@threlte/core";
  import { onMount, tick } from "svelte";
  import { MathUtils } from "three";

  import { listMeshes } from "#lib/client/index.js";
  import DeleteModel from "#lib/components/layout/DeleteModel.svelte";
  import LayoutView from "#lib/components/layout/LayoutView.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import { loadLayout } from "#lib/layout.js";
  import { LayoutEditor } from "#lib/layoutEditor.svelte.js";
  import { outOfDateSequences } from "#lib/rebake.js";
  import { notify } from "#lib/utils.js";
  import { beforeNavigate } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";

  let editor: LayoutEditor | undefined = $state.raw();
  let meshes: Mesh[] = $state([]);
  let view: ReturnType<typeof LayoutView> | undefined = $state();

  let selectedId: string | undefined = $state();
  let mode: "translate" | "rotate" = $state("translate");
  let snap = $state(false);
  let showOrder = $state(false);
  let outOfDate = $state(0);
  let saving = $state(false);
  let resizePercent = $state(100);

  const selected = $derived(editor?.model(selectedId));
  const controllers = $derived(
    editor?.current.controllers.filter((c) =>
      c.wiring.some((w) => "model_id" in w && w.model_id === selectedId),
    ) ?? [],
  );

  // Moving a model that's wired in parts would lose how it was split
  const isSplit = $derived(
    controllers.length > 1 ||
      controllers.some((c) =>
        c.wiring.some((w) => "model_id" in w && w.model_id === selectedId && w.range),
      ),
  );

  /** "3rd of 4" for a model's place on its controller */
  function wiringPosition(controller: Controller, modelId: string): string {
    const models = controller.wiring.filter((w) => "model_id" in w);
    if (models.length === 1) return "The only model on this controller.";
    const position = models.findIndex((w) => w.model_id === modelId) + 1;
    return `Number ${position} of ${models.length} on this controller.`;
  }

  const AXES = ["X", "Y", "Z"];

  onMount(async () => {
    const { data } = await listMeshes();
    meshes = data ?? [];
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

  beforeNavigate((navigation) => {
    if (!editor?.dirty) return;
    // The browser asks for itself when leaving the app completely
    if (navigation.willUnload || !confirm("Leave without saving your changes to the layout?")) {
      navigation.cancel();
    }
  });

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

  function setPlacement(part: "position" | "rotation", axis: number, input: HTMLInputElement) {
    if (!editor || !selected) return;
    const value = input.valueAsNumber;
    if (Number.isFinite(value)) {
      const changed: [number, number, number] = [...selected.placement[part]];
      changed[axis] = part === "rotation" ? MathUtils.degToRad(value) : value;
      editor.place(selected.id, { ...selected.placement, [part]: changed });
    }
    input.value = display(part, axis);
  }

  function display(part: "position" | "rotation", axis: number): string {
    const value = selected?.placement[part][axis] ?? 0;
    const shown = part === "rotation" ? MathUtils.radToDeg(value).toFixed(1) : value.toFixed(3);
    return String(Number(shown));
  }

  function resize() {
    if (editor && selected) editor.resize(selected.id, resizePercent / 100);
    resizePercent = 100;
  }

  function onkeydown(e: KeyboardEvent) {
    const typing =
      e.target instanceof HTMLElement && e.target.matches("input, select, textarea");
    if (!editor || typing) return;

    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (key === "z" && e.shiftKey) editor.redo();
      else if (key === "z") editor.undo();
      else if (key === "y") editor.redo();
      else if (key === "s") save();
      else return;
      e.preventDefault();
    } else if (key === "escape") {
      selectedId = undefined;
    }
  }
</script>

<svelte:window {onkeydown} />

<svelte:head>
  <title>LEDPlayr: Layout</title>
</svelte:head>

<div class="flex grow flex-col gap-4 p-5">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h1 class="text-2xl">Layout</h1>

    {#if editor}
      <div class="flex flex-wrap items-center gap-2">
        {#if editor.dirty}
          <span class="badge badge-warning">Not saved</span>
        {/if}
        <button class="btn btn-sm" disabled={!editor.canUndo} onclick={() => editor?.undo()}>
          <PhArrowCounterClockwise />
          Undo
        </button>
        <button class="btn btn-sm" disabled={!editor.canRedo} onclick={() => editor?.redo()}>
          <PhArrowClockwise />
          Redo
        </button>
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
    <div role="alert" class="alert alert-info">
      <span>
        {outOfDate === 1 ? "1 sequence was" : `${outOfDate} sequences were`} baked with an older layout.
        <a class="link" href={resolve("/sequences")}>Bake again</a>
      </span>
    </div>
  {/if}

  {#if editor}
    <div class="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_20rem]">
      <Panel title="View">
        {#snippet headerRight()}
          <div class="flex flex-wrap items-center gap-2">
            <div class="join">
              <button
                class="btn btn-xs join-item"
                class:btn-active={mode === "translate"}
                aria-pressed={mode === "translate"}
                onclick={() => (mode = "translate")}>
                <PhArrowsOutCardinal />
                Move
              </button>
              <button
                class="btn btn-xs join-item"
                class:btn-active={mode === "rotate"}
                aria-pressed={mode === "rotate"}
                onclick={() => (mode = "rotate")}>
                <PhRepeat />
                Turn
              </button>
            </div>
            <button
              class="btn btn-xs"
              class:btn-active={snap}
              aria-pressed={snap}
              title="Move in steps of 5cm and turn in steps of 15°"
              onclick={() => (snap = !snap)}>
              <PhMagnetStraight />
              Snap
            </button>
            <button
              class="btn btn-xs"
              class:btn-active={showOrder}
              aria-pressed={showOrder}
              title="Show which way the data runs along each model"
              onclick={() => (showOrder = !showOrder)}>
              <PhPath />
              Data order
            </button>
            <button class="btn btn-xs" onclick={() => view?.focus(selectedId)}>
              <PhCornersOut />
              {selected ? "Zoom to model" : "Zoom to fit"}
            </button>
          </div>
        {/snippet}

        <div class="h-[65vh] min-h-80 touch-none overflow-hidden rounded-lg bg-neutral-900">
          <Canvas>
            <LayoutView
              layout={editor.current}
              {meshes}
              bind:selectedId
              {mode}
              {snap}
              {showOrder}
              onPlace={(id, placement) => editor?.place(id, placement)}
              bind:this={view} />
          </Canvas>
        </div>
        <p class="mt-2 text-xs opacity-60">
          {#if showOrder}
            The first light on each model has a white square behind it. Data runs from blue to
            yellow, and white lines show where it goes on to the next model.
          {:else}
            Click a model to select it. Drag to look around, right-click and drag to move
            sideways, and scroll to zoom.
          {/if}
        </p>
      </Panel>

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

                {#each [{ part: "position", title: "Position (m)", step: 0.01 }, { part: "rotation", title: "Turned (°)", step: 1 }] as const as { part, title, step } (part)}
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

                {#if !selected.shape}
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
                {/if}

                <label class="select select-sm w-full">
                  <span class="label">Controller</span>
                  <select
                    value={controllers[0]?.id ?? ""}
                    disabled={isSplit}
                    onchange={(e) =>
                      editor?.wire(selected.id, e.currentTarget.value || undefined)}>
                    <option value="">Not wired</option>
                    {#each editor.current.controllers as c (c.id)}
                      <option value={c.id}>{c.name}</option>
                    {/each}
                  </select>
                </label>
                <p class="text-sm opacity-70">
                  {selected.nodes.length} lights.
                  {#if isSplit}
                    Wired in parts on {controllers.map((c) => c.name).join(", ")}.
                  {:else if controllers[0]}
                    {wiringPosition(controllers[0], selected.id)}
                  {/if}
                  {#each controllers as c (c.id)}
                    <a class="link" href={resolve(`/controllers?controller=${c.id}`)}>
                      Change the order on {c.name}
                    </a>
                  {/each}
                </p>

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

        <Panel title="Models">
          {#if editor.current.models.length > 0}
            <ul class="menu menu-sm w-full p-0">
              {#each editor.current.models as model (model.id)}
                <li>
                  <button
                    class:menu-active={model.id === selectedId}
                    aria-pressed={model.id === selectedId}
                    onclick={() => {
                      selectedId = model.id === selectedId ? undefined : model.id;
                    }}>
                    {model.name}
                  </button>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="text-gray-500">No models yet.</p>
          {/if}
        </Panel>
      </div>
    </div>
  {/if}
</div>
