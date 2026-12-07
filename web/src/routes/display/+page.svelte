<script lang="ts">
  import type { Color, Layout, Mesh, Scene, Sequence } from "#lib/client/index.js";

  import PhArrowsIn from "~icons/ph/arrows-in";
  import PhArrowsOut from "~icons/ph/arrows-out";
  import PhCornersOut from "~icons/ph/corners-out";
  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
  import PhPlayDuotone from "~icons/ph/play-duotone";
  import PhStopDuotone from "~icons/ph/stop-duotone";
  import PhSun from "~icons/ph/sun";
  import PhTestTubeDuotone from "~icons/ph/test-tube-duotone";

  import { Canvas } from "@threlte/core";
  import { AnimationFrames } from "runed";
  import { onDestroy, onMount } from "svelte";

  import {
    getTestPattern,
    listMeshes,
    listScenes,
    runTest,
    startScheduler,
    stop,
    updateScene,
  } from "#lib/client/index.js";
  import Panel from "#lib/components/Panel.svelte";
  import TestForm from "#lib/components/test/TestForm.svelte";
  import VirtualDisplay from "#lib/components/VirtualDisplay.svelte";
  import { indexLayout, loadLayout } from "#lib/layout.js";
  import { patterns, playerStatus } from "#lib/stores.js";
  import { isPlaying, notify, rotate, updateStatus } from "#lib/utils.js";

  const OFF: Color = { r: 0, g: 0, b: 0 };

  let layout: Layout | undefined = $state.raw();
  const index = $derived(layout && indexLayout(layout));
  let meshes: Mesh[] = $state([]);
  let view: ReturnType<typeof VirtualDisplay> | undefined = $state();

  /** What to show on each model, by ID */
  let tests: Record<string, Sequence | undefined> = $state({});
  let selectedId: string | undefined = $state();
  const selected = $derived(selectedId ? index?.models.get(selectedId)?.model : undefined);
  const anyTests = $derived(Object.values(tests).some((t) => t !== undefined));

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

  // Patterns are gradients worked out by the server, so the preview needs to
  // fetch one for each length
  async function loadPattern(sequence: Sequence, length: number) {
    const name =
      "pattern" in sequence
        ? sequence.pattern
        : "moving_pattern" in sequence
          ? sequence.moving_pattern
          : undefined;
    const key = `${name}@${length}`;
    if (!name || $patterns[key]) return;
    const { data } = await getTestPattern({ body: sequence, query: { length } });
    if (data) $patterns[key] = data;
  }

  function setTests(ids: string[], sequence: Sequence | undefined) {
    for (const id of ids) {
      tests[id] = sequence;
      const length = index?.models.get(id)?.nodes.length;
      if (sequence && length) loadPattern(sequence, length);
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

  const colors = $derived(
    layout?.models.flatMap((m) => modelColors(m.nodes.length, tests[m.id])) ?? [],
  );

  function describe(test: Sequence | undefined): string {
    if (!test) return "";
    if ("solid" in test) return "Solid";
    if ("chase" in test) return "Chase";
    if ("pattern" in test) return test.pattern;
    if ("moving_pattern" in test) return `${test.moving_pattern}, moving`;
    return "Custom";
  }

  async function startTest() {
    const enabled = Object.entries(tests).filter(
      (t): t is [string, Sequence] => t[1] !== undefined,
    );
    const { error } =
      enabled.length > 0
        ? await runTest({ body: { step_ms: step, tests: Object.fromEntries(enabled) } })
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
  <title>LEDPlayr: Test Display</title>
</svelte:head>

<div class="flex grow flex-col gap-4 p-5">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h1 class="text-2xl">Test Display</h1>

    <div class="flex flex-wrap items-center gap-2">
      <span class="badge capitalize" class:badge-success={isPlaying($playerStatus)}>
        {$playerStatus}
      </span>
      <button
        class="btn btn-sm"
        onclick={stopPlayer}
        disabled={isPlaying($playerStatus) === false}>
        <PhStopDuotone />
        Stop
      </button>
      <button class="btn btn-sm" onclick={start} disabled={$playerStatus === "scheduler"}>
        <PhPlayDuotone />
        Start Scheduler
      </button>
      <button
        class="btn btn-primary btn-sm"
        onclick={startTest}
        disabled={!anyTests || $playerStatus === "testing"}>
        <PhTestTubeDuotone />
        Start Test
      </button>
    </div>
  </div>

  {#if index}
    <div class="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_20rem]">
      <Panel title="Preview">
        {#snippet headerRight()}
          <div class="flex flex-wrap items-center gap-2">
            <label class="flex items-center gap-2" title="Brightness of the house">
              <PhSun aria-hidden="true" />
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
              {selected ? "Zoom to model" : "Zoom to fit"}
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
                selectedId = id;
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
          Click a model to choose what it shows. Press Start Test to send it to the real lights.
        </p>
      </Panel>

      <div class="flex flex-col gap-4">
        <Panel title={selected?.name ?? "Every model"}>
          <div class="flex flex-col gap-3">
            {#key selectedId}
              {#if selected}
                <TestForm
                  sequence={tests[selected.id]}
                  onChange={(s) => setTests([selected.id], s)} />
              {:else}
                <!-- Shows the first model's test, as they may not all be the same -->
                <TestForm
                  sequence={tests[index.layout.models[0]?.id]}
                  onChange={(s) => setTests([...index.models.keys()], s)} />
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
          <ul class="menu menu-sm w-full p-0">
            <li>
              <button
                class:menu-active={!selected}
                aria-pressed={!selected}
                onclick={() => {
                  selectedId = undefined;
                }}>
                Every model
              </button>
            </li>
            {#each index.layout.models as model (model.id)}
              <li>
                <button
                  class="flex"
                  class:menu-active={model.id === selectedId}
                  aria-pressed={model.id === selectedId}
                  onclick={() => {
                    selectedId = model.id;
                  }}>
                  <span class="grow">{model.name}</span>
                  <span class="text-xs capitalize opacity-60">{describe(tests[model.id])}</span>
                </button>
              </li>
            {/each}
          </ul>
        </Panel>

        <Panel title="Cameras">
          <div class="flex flex-col gap-2">
            <label class="select select-sm w-full">
              <span class="label">View from</span>
              <select bind:value={selectedScene} onchange={restoreCamera}>
                <option value="">Default</option>
                {#each scenes as s (s.name)}
                  <option value={s.name}>{s.name}</option>
                {/each}
              </select>
            </label>
            <div class="join">
              <label class="input input-sm join-item grow">
                <span class="label">Save as</span>
                <input type="text" bind:value={newSceneName} placeholder="Front" />
              </label>
              <button
                class="btn btn-sm join-item"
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
