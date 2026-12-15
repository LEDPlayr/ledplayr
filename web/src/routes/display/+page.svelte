<script lang="ts">
  import type {
    Color,
    Layout,
    Mesh,
    Scene,
    Sequence,
    Test,
    TestTarget,
  } from "#lib/client/index.js";

  import PhArrowsIn from "~icons/ph/arrows-in";
  import PhArrowsOut from "~icons/ph/arrows-out";
  import PhCornersOut from "~icons/ph/corners-out";
  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
  import PhPlayDuotone from "~icons/ph/play-duotone";
  import PhStopDuotone from "~icons/ph/stop-duotone";
  import PhSunDuotone from "~icons/ph/sun-duotone";
  import PhTestTubeDuotone from "~icons/ph/test-tube-duotone";

  import { Canvas } from "@threlte/core";
  import { AnimationFrames } from "runed";
  import { onDestroy, onMount } from "svelte";

  import {
    delScene,
    listMeshes,
    listScenes,
    runTest,
    startScheduler,
    stop,
    updateScene,
  } from "#lib/client/index.js";
  import Delete from "#lib/components/Delete.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import PlayChooser from "#lib/components/PlayChooser.svelte";
  import TestForm from "#lib/components/test/TestForm.svelte";
  import VirtualDisplay from "#lib/components/VirtualDisplay.svelte";
  import { indexLayout, loadLayout, submodelNodes } from "#lib/layout.js";
  import { loadPattern } from "#lib/patterns.js";
  import { patterns, playerStatus } from "#lib/stores.js";
  import { isPlaying, notify, rotate, updateStatus } from "#lib/utils.js";

  const OFF: Color = { r: 0, g: 0, b: 0 };

  let layout: Layout | undefined = $state.raw();
  const index = $derived(layout && indexLayout(layout));
  let meshes: Mesh[] = $state([]);
  let view: ReturnType<typeof VirtualDisplay> | undefined = $state();

  /** What's being tested. The last one changed is shown over the others. */
  let tests: Test[] = $state([]);
  /** What the form is changing, or every model */
  let chosen: TestTarget | undefined = $state();
  const anyTests = $derived(tests.length > 0);

  const keyOf = (t: TestTarget) =>
    t.type === "model"
      ? `model:${t.model_id}`
      : t.type === "submodel"
        ? `submodel:${t.model_id}/${t.submodel_id}`
        : `group:${t.group_id}`;
  const testOf = (target: TestTarget) =>
    tests.find((t) => keyOf(t.target) === keyOf(target))?.sequence;
  const everyModel = $derived(
    layout?.models.map((m) => ({ type: "model" as const, model_id: m.id })) ?? [],
  );

  /** The model to point the camera at */
  const selectedId = $derived(chosen && "model_id" in chosen ? chosen.model_id : undefined);
  const title = $derived.by(() => {
    if (!chosen || !layout) return "Every model";
    const target = chosen;
    if (target.type === "group")
      return layout.groups.find((g) => g.id === target.group_id)?.name;
    const model = layout.models.find((m) => m.id === target.model_id);
    if (target.type === "model") return model?.name;
    const submodel = model?.submodels.find((s) => s.id === target.submodel_id);
    return `${model?.name} / ${submodel?.name}`;
  });

  /** Where each model's lights start in the preview */
  const starts = $derived.by(() => {
    const out: Record<string, number> = {};
    let at = 0;
    for (const m of layout?.models ?? []) {
      out[m.id] = at;
      at += m.nodes.length;
    }
    return out;
  });

  /** Every light a test covers, in order, as its place in the preview */
  function lightsOf(target: TestTarget): number[] {
    if (!layout) return [];
    const whole = (modelId: string) => {
      const model = layout?.models.find((m) => m.id === modelId);
      return model ? model.nodes.map((_, i) => starts[model.id] + i) : [];
    };
    const part = (modelId: string, submodelId: string) => {
      const model = layout?.models.find((m) => m.id === modelId);
      const submodel = model?.submodels.find((s) => s.id === submodelId);
      return model && submodel
        ? submodelNodes(model, submodel).map((i) => starts[model.id] + i)
        : [];
    };
    if (target.type === "model") return whole(target.model_id);
    if (target.type === "submodel") return part(target.model_id, target.submodel_id);
    const group = layout.groups.find((g) => g.id === target.group_id);
    return (group?.members ?? []).flatMap((m) =>
      m.kind === "model" ? whole(m.model_id) : part(m.model_id, m.submodel_id),
    );
  }
  const testLights = $derived(tests.map((t) => lightsOf(t.target)));

  let step = $state(40);
  let offset = $state(0);
  let light = $state(3);

  let scenes: Scene[] = $state([]);
  let selectedScene = $state("");
  let newSceneName = $state("");

  let isFullscreen = $state(false);
  let viewWrapper: HTMLDivElement | undefined = $state();

  new AnimationFrames(
    () => {
      offset++;
    },
    { fpsLimit: () => 1000 / step },
  );

  onMount(async () => {
    const [loaded] = await Promise.all([loadLayout(), loadScenes(), loadMeshes()]);
    layout = loaded;
  });

  const loadScenes = async () => {
    const { data, error } = await listScenes();
    scenes = data ?? scenes;
    if (error) notify(`${error.error}`, "error");
  };

  const loadMeshes = async () => {
    const { data, error } = await listMeshes();
    meshes = data ?? meshes;
    if (error) notify(`${error.error}`, "error");
  };

  /** Change what some things show. Changed ones go on top of the rest. */
  function setTests(targets: TestTarget[], sequence: Sequence | undefined) {
    const keys = targets.map(keyOf);
    const rest = tests.filter((t) => !keys.includes(keyOf(t.target)));
    tests = sequence ? [...rest, ...targets.map((target) => ({ target, sequence }))] : rest;
    for (const target of targets) {
      const length = lightsOf(target).length;
      const pattern =
        sequence && "pattern" in sequence
          ? sequence.pattern
          : sequence && "moving_pattern" in sequence
            ? sequence.moving_pattern
            : undefined;
      if (pattern && length) loadPattern(pattern, length);
    }
    updateRunningTest();
  }

  function modelColors(count: number, test: Sequence | undefined): Color[] {
    const off: Color[] = Array(count).fill(OFF);
    if (!test) return off;
    if ("solid" in test) return Array(count).fill(test.solid);
    if ("chase" in test) {
      return rotate(off.fill(test.chase.color, 0, Math.min(test.chase.width, count)), offset);
    }
    if ("pattern" in test) return $patterns[`${test.pattern}@${count}`] ?? off;
    if ("moving_pattern" in test) {
      return rotate($patterns[`${test.moving_pattern}@${count}`] ?? off, offset);
    }
    return off;
  }

  const colors = $derived.by(() => {
    const out: Color[] = Array(index?.nodes.length ?? 0).fill(OFF);
    tests.forEach((test, i) => {
      const lights = testLights[i];
      const shown = modelColors(lights.length, test.sequence);
      lights.forEach((light, j) => (out[light] = shown[j]));
    });
    return out;
  });

  function describe(test: Sequence | undefined): string {
    if (!test) return "";
    if ("solid" in test) return "Solid";
    if ("chase" in test) return "Chase";
    if ("pattern" in test) return test.pattern;
    if ("moving_pattern" in test) return `${test.moving_pattern}, moving`;
    return "Custom";
  }

  async function startTest() {
    const { error } =
      tests.length > 0
        ? await runTest({ body: { step_ms: step, tests: $state.snapshot(tests) } })
        : await stop();
    if (error) notify(`${error.error}`, "error");
    await updateStatus();
  }

  // Once a test is running, changes go straight to the real lights. Wait for a
  // pause, as dragging a color picker changes it many times a second.
  let pendingUpdate: ReturnType<typeof setTimeout> | undefined;
  function updateRunningTest() {
    clearTimeout(pendingUpdate);
    if ($playerStatus !== "testing") return;
    pendingUpdate = setTimeout(() => {
      if ($playerStatus === "testing") startTest();
    }, 250);
  }
  onDestroy(() => clearTimeout(pendingUpdate));

  async function stopPlayer() {
    clearTimeout(pendingUpdate);
    const { error } = await stop();
    if (error) notify(`${error.error}`, "error");
    await updateStatus();
  }

  async function start() {
    const { error } = await startScheduler();
    if (error) notify(`${error.error}`, "error");
    await updateStatus();
  }

  async function saveCamera() {
    const name = newSceneName.trim();
    const camera = view?.getCamera();
    if (!name || !camera) return;

    const { error } = await updateScene({ path: { scene: name }, body: { name, ...camera } });
    if (error) {
      notify(`${error.error}`, "error");
      return;
    }
    await loadScenes();
    selectedScene = name;
    newSceneName = "";
    notify("Camera saved", "success");
  }

  async function deleteCamera() {
    const name = selectedScene;
    const { error, response } = await delScene({ path: { scene: name } });
    // One that's already gone is as good as deleted
    if (error && response?.status !== 404) notify(`${error.error}`, "error");
    else notify(`Deleted the view from ${name}`, "success");
    selectedScene = "";
    restoreCamera();
    await loadScenes();
  }

  function restoreCamera() {
    const scene = scenes.find((s) => s.name === selectedScene);
    if (scene) view?.restoreCamera(scene);
    else view?.focus();
  }

  async function toggleFullscreen() {
    try {
      if (isFullscreen) await document.exitFullscreen();
      else await viewWrapper?.requestFullscreen();
    } catch (err) {
      notify(`Error attempting to change fullscreen mode: ${err}`, "error");
    }
  }
</script>

<svelte:document
  onfullscreenchange={() => {
    isFullscreen = !!document.fullscreenElement;
  }} />

<svelte:head>
  <title>LEDPlayr: Test Lights</title>
</svelte:head>

<div class="flex grow flex-col gap-4 p-5">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h1 class="text-2xl">Test Lights</h1>

    <div class="flex flex-wrap items-start gap-2">
      <PlayChooser />
      <span
        class="badge badge-sm mt-1 capitalize"
        class:badge-success={isPlaying($playerStatus)}>
        {$playerStatus}
      </span>
      <button
        class="btn btn-secondary btn-sm"
        onclick={stopPlayer}
        disabled={isPlaying($playerStatus) === false}>
        <PhStopDuotone />
        Stop
      </button>
      <button
        class="btn btn-secondary btn-sm"
        onclick={start}
        disabled={$playerStatus === "scheduler"}>
        <PhPlayDuotone />
        Start the scheduler
      </button>
      <button
        class="btn btn-secondary btn-sm"
        onclick={startTest}
        disabled={!anyTests || $playerStatus === "testing"}>
        <PhTestTubeDuotone />
        Start test
      </button>
    </div>
  </div>

  {#if index}
    <div class="grid grid-cols-1 gap-4 @7xl:grid-cols-[1fr_20rem]">
      <Panel title="Preview">
        {#snippet headerRight()}
          <div class="flex flex-wrap items-center gap-2">
            <label class="flex items-center gap-2" title="Brightness of the house">
              <PhSunDuotone aria-hidden="true" />
              <input
                type="range"
                min="0"
                max="10"
                step="0.5"
                aria-label="Brightness of the house"
                bind:value={light}
                class="range range-xs w-24" />
            </label>
            <button class="btn btn-xs" onclick={() => view?.focus(selectedId)}>
              <PhCornersOut />
              {selectedId ? "Zoom to model" : "Zoom to fit"}
            </button>
            <button class="btn btn-xs" onclick={toggleFullscreen}>
              <PhArrowsOut />
              Full screen
            </button>
          </div>
        {/snippet}

        <div
          bind:this={viewWrapper}
          class="relative h-[65vh] min-h-80 touch-none overflow-hidden bg-neutral-900"
          class:rounded-lg={!isFullscreen}>
          <Canvas>
            <VirtualDisplay
              {index}
              {colors}
              {light}
              {meshes}
              {selectedId}
              onSelect={(id) => {
                chosen = id ? { type: "model", model_id: id } : undefined;
              }}
              bind:this={view} />
          </Canvas>
          {#if isFullscreen}
            <button class="btn btn-sm absolute top-3 right-3" onclick={toggleFullscreen}>
              <PhArrowsIn />
              Exit full screen
            </button>
          {/if}
        </div>
        <p class="mt-2 text-xs opacity-60">
          Click a model, submodel or group to choose what it shows. Where they overlap, the last
          one changed is shown. Press Start test to send it to the real lights.
        </p>
      </Panel>

      <div class="flex flex-col gap-4">
        <Panel title={title ?? ""}>
          <div class="flex flex-col gap-3">
            {#key chosen && keyOf(chosen)}
              {#if chosen}
                {@const target = chosen}
                <TestForm sequence={testOf(target)} onChange={(s) => setTests([target], s)} />
                {#if target.type === "group"}
                  <p class="text-sm opacity-70">
                    The group's members are tested as one string of lights, in the group's
                    order.
                  </p>
                {/if}
              {:else}
                <!-- Shows the first model's test, as they may not all be the same -->
                <TestForm
                  sequence={everyModel[0] && testOf(everyModel[0])}
                  onChange={(s) => setTests(everyModel, s)} />
              {/if}
            {/key}

            <label class="flex items-center gap-2 text-sm">
              <span class="whitespace-nowrap">Step {step}ms</span>
              <input
                type="range"
                min="10"
                max="100"
                step="5"
                bind:value={step}
                onchange={updateRunningTest}
                class="range range-xs grow" />
            </label>
          </div>
        </Panel>

        <Panel title="Models">
          <ul class="menu menu-sm w-full gap-1 p-0">
            <li>
              <button
                class:menu-active={!chosen}
                aria-pressed={!chosen}
                onclick={() => {
                  chosen = undefined;
                }}>
                Every model
              </button>
            </li>
            {#each index.layout.models as model (model.id)}
              {@render row({ type: "model", model_id: model.id }, model.name)}
              {#each model.submodels as submodel (submodel.id)}
                {@render row(
                  { type: "submodel", model_id: model.id, submodel_id: submodel.id },
                  submodel.name,
                  true,
                )}
              {/each}
            {/each}
          </ul>
        </Panel>

        {#if index.layout.groups.length > 0}
          <Panel title="Groups">
            <ul class="menu menu-sm w-full gap-1 p-0">
              {#each index.layout.groups as group (group.id)}
                {@render row({ type: "group", group_id: group.id }, group.name)}
              {/each}
            </ul>
          </Panel>
        {/if}

        {#snippet row(target: TestTarget, name: string, indent = false)}
          {@const active = !!chosen && keyOf(chosen) === keyOf(target)}
          <li>
            <button
              class={["flex", indent && "pl-7"]}
              class:menu-active={active}
              aria-pressed={active}
              onclick={() => {
                chosen = target;
              }}>
              <span class={["grow", indent && "opacity-80"]}>{name}</span>
              <span class="text-xs capitalize opacity-60">{describe(testOf(target))}</span>
            </button>
          </li>
        {/snippet}

        <Panel title="Cameras">
          <div class="flex flex-col gap-2">
            <div class="flex gap-2">
              <label class="select select-sm grow">
                <span class="label">View from</span>
                <select bind:value={selectedScene} onchange={restoreCamera}>
                  <option value="">Default</option>
                  {#each scenes as s (s.name)}
                    <option value={s.name}>{s.name}</option>
                  {/each}
                </select>
              </label>
              {#if selectedScene}
                {#key selectedScene}
                  <Delete
                    showText={false}
                    ondelete={deleteCamera}
                    aria-label="Delete the view from {selectedScene}" />
                {/key}
              {/if}
            </div>
            <div class="join">
              <label class="input input-sm join-item grow">
                <span class="label">Save as</span>
                <input type="text" bind:value={newSceneName} placeholder="Front" />
              </label>
              <button
                class="btn btn-sm btn-square join-item"
                aria-label="Save this camera"
                disabled={!newSceneName.trim()}
                onclick={saveCamera}>
                <PhFloppyDiskDuotone />
              </button>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  {/if}
</div>
