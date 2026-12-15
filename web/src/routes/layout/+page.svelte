<script lang="ts">
  import type { Controller, Layout, Mesh, Model } from "#lib/client/index.js";
  import type { Path, Point } from "#lib/shapes/path.js";
  import type { Shape } from "#lib/shapes/shape.js";

  import PhArrowsOutCardinal from "~icons/ph/arrows-out-cardinal";
  import PhBackspaceDuotone from "~icons/ph/backspace-duotone";
  import PhCheckFatDuotone from "~icons/ph/check-fat-duotone";
  import PhCheckSquareDuotone from "~icons/ph/check-square-duotone";
  import PhCopyDuotone from "~icons/ph/copy-duotone";
  import PhCornersOut from "~icons/ph/corners-out";
  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
  import PhHouseLineDuotone from "~icons/ph/house-line-duotone";
  import PhMagnetDuotone from "~icons/ph/magnet-duotone";
  import PhPathDuotone from "~icons/ph/path-duotone";
  import PhPencilLineDuotone from "~icons/ph/pencil-line-duotone";
  import PhPlusCircleDuotone from "~icons/ph/plus-circle-duotone";
  import PhRepeatDuotone from "~icons/ph/repeat-duotone";
  import PhShapesDuotone from "~icons/ph/shapes-duotone";
  import PhSquareDuotone from "~icons/ph/square-duotone";
  import PhXBold from "~icons/ph/x-bold";

  import { Canvas } from "@threlte/core";
  import { onMount, tick } from "svelte";
  import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from "three";

  import { ask, guardLeaving } from "#lib/ask.svelte.js";
  import { listMeshes } from "#lib/client/index.js";
  import Empty from "#lib/components/Empty.svelte";
  import DeleteModel from "#lib/components/layout/DeleteModel.svelte";
  import DrawingEditor from "#lib/components/layout/DrawingEditor.svelte";
  import GroupEditor from "#lib/components/layout/GroupEditor.svelte";
  import LayoutView from "#lib/components/layout/LayoutView.svelte";
  import MeshSettings from "#lib/components/layout/MeshSettings.svelte";
  import ShapeSettings from "#lib/components/layout/ShapeSettings.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import UndoRedo from "#lib/components/UndoRedo.svelte";
  import { distancesBetween, loadLayout, submodelNodes } from "#lib/layout.js";
  import { LayoutEditor } from "#lib/layoutEditor.svelte.js";
  import { outOfDateSequences } from "#lib/rebake.js";
  import { recognise } from "#lib/shapes/recognise.js";
  import { isWiredInParts } from "#lib/shapes/reshape.js";
  import { generate, measure, PRESETS, shapeOf } from "#lib/shapes/shape.js";
  import { countForSpacing } from "#lib/shapes/wire.js";
  import { historyKey, isTyping } from "#lib/shortcuts.js";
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
  let resizePercent = $state(100);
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

  const wiredIds = $derived(
    editor?.current.controllers.flatMap((c) =>
      c.wiring.flatMap((w) => ("model_id" in w ? [w.model_id] : [])),
    ) ?? [],
  );
  const shape = $derived(selected && shapeOf(selected));
  // Only some models have a shape to change
  const mode = $derived(chosenMode === "shape" && !shape ? "translate" : chosenMode);
  const drawing = $derived(mode === "shape" && shape?.type === "drawing" ? shape : undefined);
  let paper: ReturnType<typeof DrawingEditor> | undefined = $state();
  let highlighted: number[] = $state.raw([]);
  const controllers = $derived(
    editor?.current.controllers.filter((c) =>
      c.wiring.some((w) => "model_id" in w && w.model_id === selectedId),
    ) ?? [],
  );

  // Moving a model that's wired in parts would lose how it was split
  const isSplit = $derived(
    controllers.length > 1 ||
      controllers.some((c) => selectedId && isWiredInParts(c, selectedId)),
  );

  /** "3rd of 4" for a model's place on its controller */
  function wiringPosition(controller: Controller, modelId: string): string {
    const models = controller.wiring.filter((w) => "model_id" in w);
    if (models.length === 1) return "The only model on this controller.";
    const position = models.findIndex((w) => w.model_id === modelId) + 1;
    return `Number ${position} of ${models.length} on this controller.`;
  }

  const AXES = ["X", "Y", "Z"];

  async function loadMeshes() {
    const { data } = await listMeshes();
    meshes = data ?? [];
  }

  onMount(async () => {
    await loadMeshes();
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

  const MAX_LIGHTS = 5000;
  /** The same as a new Line */
  const TRACE_SPACING = 0.04;

  /** Points being clicked on the house, in world space, and the line they carry on */
  let tracing: { modelId?: string; points: Point[] } | undefined = $state.raw();
  const traced = $derived.by(() => {
    if (!tracing) return undefined;
    const model = editor?.model(tracing.modelId);
    const path = model && shapeOf(model);
    if (!model || path?.type !== "path") return tracing.points;
    const end = path.points.at(-1);
    return end ? [toWorld(model, end), ...tracing.points] : tracing.points;
  });

  function matrixOf({ placement }: Model): Matrix4 {
    return new Matrix4().compose(
      new Vector3(...placement.position),
      new Quaternion().setFromEuler(new Euler(...placement.rotation, "XYZ")),
      new Vector3(1, 1, 1),
    );
  }
  const toWorld = (model: Model, point: Point): Point =>
    new Vector3(...point).applyMatrix4(matrixOf(model)).toArray();
  const toModel = (model: Model, point: Point): Point =>
    new Vector3(...point)
      .applyMatrix4(matrixOf(model).invert())
      .toArray()
      .map((v) => Number(v.toFixed(4))) as Point;

  function startTracing(modelId?: string) {
    tracing = { modelId, points: [] };
    groupId = undefined;
    if (!modelId) selectedId = undefined;
  }

  async function finishTracing() {
    if (!editor || !tracing) return;
    const { modelId, points } = tracing;
    const model = editor.model(modelId);
    const old = model && shapeOf(model);
    if (model && old?.type === "path") {
      // More of the same, with the lights the same distance apart
      if (points.length === 0) return;
      const [before] = measure(old);
      const gap = old.lights > 1 ? before.length / (old.lights - 1) : TRACE_SPACING;
      const next = { ...old, points: [...old.points, ...points.map((p) => toModel(model, p))] };
      const lights = countForSpacing(measure(next)[0].length, next.closed, gap);
      if (await reshape({ ...next, lights: Math.min(MAX_LIGHTS, lights) })) {
        tracing = undefined;
        stick = true;
      }
      return;
    }
    if (points.length < 2) return;
    const start = new Vector3(...points[0]);
    const shape: Path = {
      type: "path",
      points: points.map((p) =>
        new Vector3(...p)
          .sub(start)
          .toArray()
          .map((v) => Number(v.toFixed(4))),
      ) as Point[],
      closed: false,
      smooth: false,
      lights: 1,
      reverse: false,
    };
    const lights = countForSpacing(measure(shape)[0].length, false, TRACE_SPACING);
    selectedId = editor.add(
      "Traced line",
      { ...shape, lights: Math.min(MAX_LIGHTS, lights) },
      start.toArray(),
    );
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
  const comparison = $derived.by(() => {
    if (!comparing || !selected) return undefined;
    const cm = distancesBetween(comparing, selected).map((d) => d * 100);
    return {
      average: cm.reduce((a, b) => a + b, 0) / cm.length,
      furthest: Math.max(...cm),
      lightsBefore: comparing.nodes.length,
    };
  });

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
            {#if tracing}
              <div class="flex flex-wrap items-center gap-2">
                <button
                  class="btn btn-xs"
                  disabled={tracing.points.length === 0}
                  onclick={removeTraced}>
                  <PhBackspaceDuotone />
                  Remove last point
                </button>
                <button class="btn btn-xs" onclick={() => (tracing = undefined)}>
                  <PhXBold />
                  Cancel
                </button>
                <button
                  class="btn btn-primary btn-xs"
                  disabled={!canFinish}
                  onclick={finishTracing}>
                  <PhCheckFatDuotone />
                  Finish
                </button>
              </div>
            {:else}
              <div class="flex flex-wrap items-center gap-2">
                {#if meshes.length > 0}
                  <button
                    class="btn btn-xs"
                    title="Make a line by clicking along the house"
                    onclick={() => startTracing()}>
                    <PhPencilLineDuotone />
                    Trace
                  </button>
                {/if}
                <div class="join">
                  <button
                    class="btn btn-xs join-item"
                    class:btn-active={mode === "translate"}
                    aria-pressed={mode === "translate"}
                    onclick={() => (chosenMode = "translate")}>
                    <PhArrowsOutCardinal />
                    Move
                  </button>
                  <button
                    class="btn btn-xs join-item"
                    class:btn-active={mode === "rotate"}
                    aria-pressed={mode === "rotate"}
                    onclick={() => (chosenMode = "rotate")}>
                    <PhRepeatDuotone />
                    Turn
                  </button>
                  {#if shape}
                    <button
                      class="btn btn-xs join-item"
                      class:btn-active={mode === "shape"}
                      aria-pressed={mode === "shape"}
                      onclick={() => (chosenMode = "shape")}>
                      <PhShapesDuotone />
                      Shape
                    </button>
                  {/if}
                </div>
                <button
                  class="btn btn-xs"
                  class:btn-active={snap}
                  aria-pressed={snap}
                  title="Move in steps of 5cm and turn in steps of 15°"
                  onclick={() => (snap = !snap)}>
                  <PhMagnetDuotone />
                  Snap
                </button>
                <button
                  class="btn btn-xs"
                  class:btn-active={showOrder}
                  aria-pressed={showOrder}
                  title="Show which way the data runs along each model"
                  onclick={() => (showOrder = !showOrder)}>
                  <PhPathDuotone />
                  Data order
                </button>
                <button class="btn btn-xs" onclick={() => view?.focus(selectedId)}>
                  <PhCornersOut />
                  {selected ? "Zoom to model" : "Zoom to fit"}
                </button>
                {#if mode === "shape" && (shape?.type === "path" || shape?.type === "drops") && meshes.length > 0}
                  <button
                    class="btn btn-xs"
                    class:btn-active={stick}
                    aria-pressed={stick}
                    title="Dragging a point puts it on the house"
                    onclick={() => (stick = !stick)}>
                    <PhHouseLineDuotone />
                    Stick to house
                  </button>
                {/if}
              </div>
            {/if}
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
                <p class="text-sm opacity-70">
                  {selected.submodels.length === 1
                    ? "1 submodel."
                    : `${selected.submodels.length} submodels.`}
                  <a class="link" href={resolve(`/submodels?model=${selected.id}`)}>
                    Edit submodels
                  </a>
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
            {#if comparison}
              <div
                role="alert"
                class="alert alert-soft mb-4 flex flex-col items-start gap-2 text-sm">
                <p>
                  The old lights are shown in pink. The new ones are {comparison.average.toFixed(
                    1,
                  )}cm away on average, and {comparison.furthest.toFixed(1)}cm at most.
                </p>
                {#if comparison.lightsBefore !== selected?.nodes.length}
                  <p class="text-warning">
                    It had {comparison.lightsBefore} lights before.
                  </p>
                {/if}
                <div class="flex gap-2">
                  <button class="btn btn-primary btn-sm" onclick={() => (rebuilt = undefined)}>
                    Keep the new ones
                  </button>
                  <button
                    class="btn btn-sm"
                    onclick={() => {
                      if (rebuilt) editor?.undoTo(rebuilt.before);
                      rebuilt = undefined;
                    }}>
                    Go back
                  </button>
                </div>
              </div>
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
          {#if editor.current.models.length > 0}
            <ul class="menu menu-sm w-full gap-1 p-0">
              {#each editor.current.models as model (model.id)}
                {@const member = members[model.id]}
                <li>
                  <button
                    class="flex"
                    class:menu-active={model.id === selectedId}
                    aria-pressed={group ? member === "all" : model.id === selectedId}
                    onclick={() => {
                      if (group) editor?.toggleModel(group.id, model.id);
                      else selectedId = model.id === selectedId ? undefined : model.id;
                    }}>
                    {#if group}
                      {#if member === "all"}
                        <PhCheckSquareDuotone class="text-info" aria-hidden="true" />
                      {:else}
                        <PhSquareDuotone class="opacity-40" aria-hidden="true" />
                      {/if}
                    {/if}
                    <span class="grow">{model.name}</span>
                    {#if !wiredIds.includes(model.id)}
                      <span class="badge badge-warning badge-xs">Not wired</span>
                    {/if}
                    <span class="text-xs opacity-60">{model.nodes.length}</span>
                  </button>
                </li>
              {/each}
            </ul>
          {:else}
            <Empty>
              No models yet. Add a shape to make one. If you used an earlier version of
              LEDPlayr, your data needs converting first: see "Moving from xLights" in the
              README.
            </Empty>
          {/if}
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
          <p class="mb-2 text-sm opacity-70">
            The sequence editor can run one effect across all the models in a group.
          </p>
          {#if editor.current.groups.length > 0}
            <ul class="menu menu-sm w-full gap-1 p-0">
              {#each editor.current.groups as g (g.id)}
                <li>
                  <button
                    class="flex"
                    class:menu-active={g.id === groupId}
                    aria-pressed={g.id === groupId}
                    onclick={() => chooseGroup(g.id === groupId ? undefined : g.id)}>
                    <span class="grow">{g.name}</span>
                    <span class="text-xs opacity-60">
                      {g.members.length === 1 ? "1 member" : `${g.members.length} members`}
                    </span>
                  </button>
                </li>
              {/each}
            </ul>
          {/if}
        </Panel>

        <Panel title="Meshes" collapsible open={meshes.length === 0}>
          <MeshSettings {meshes} onChange={loadMeshes} />
        </Panel>
      </div>
    </div>
  {/if}
</div>
