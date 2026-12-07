<script lang="ts">
  import type { Mesh } from "#lib/client/index.js";

  import PhArrowClockwise from "~icons/ph/arrow-clockwise";
  import PhArrowCounterClockwise from "~icons/ph/arrow-counter-clockwise";
  import PhArrowsOutCardinal from "~icons/ph/arrows-out-cardinal";
  import PhCornersOut from "~icons/ph/corners-out";
  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
  import PhMagnetStraight from "~icons/ph/magnet-straight";
  import PhRepeat from "~icons/ph/repeat";

  import { Canvas } from "@threlte/core";
  import { onMount } from "svelte";
  import { MathUtils } from "three";

  import { listMeshes } from "#lib/client/index.js";
  import LayoutView from "#lib/components/layout/LayoutView.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import { loadLayout } from "#lib/layout.js";
  import { LayoutEditor } from "#lib/layoutEditor.svelte.js";
  import { notify } from "#lib/utils.js";
  import { beforeNavigate } from "$app/navigation";

  let editor: LayoutEditor | undefined = $state.raw();
  let meshes: Mesh[] = $state([]);
  let view: ReturnType<typeof LayoutView> | undefined = $state();

  let selectedId: string | undefined = $state();
  let mode: "translate" | "rotate" = $state("translate");
  let snap = $state(false);
  let saving = $state(false);
  let resizePercent = $state(100);

  const selected = $derived(editor?.model(selectedId));
  const controllers = $derived(
    editor?.current.controllers.filter((c) =>
      c.wiring.some((w) => "model_id" in w && w.model_id === selectedId),
    ) ?? [],
  );

  const AXES = ["X", "Y", "Z"];

  onMount(async () => {
    const { data } = await listMeshes();
    meshes = data ?? [];
    const layout = await loadLayout();
    if (layout) editor = new LayoutEditor(layout);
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
    if (error) notify(error, "error", 8000);
    else notify("Layout saved", "success");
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
              onPlace={(id, placement) => editor?.place(id, placement)}
              bind:this={view} />
          </Canvas>
        </div>
        <p class="mt-2 text-xs opacity-60">
          Click a model to select it. Drag to look around, right-click and drag to move
          sideways, and scroll to zoom.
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

                <p class="text-sm opacity-70">
                  {selected.nodes.length} lights.
                  {controllers.length > 0
                    ? `On ${controllers.map((c) => c.name).join(", ")}.`
                    : "Not wired to a controller."}
                </p>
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
