<script lang="ts">
  import type { Scene, SequenceMeta } from "#lib/client/index.js";
  import type { Dimension, EffectDefinition } from "#lib/effects.js";
  import type { Clip, ClipEffect } from "#lib/sequenceProject.js";
  import type { Transition } from "#lib/transitions.js";

  import { onMount, untrack } from "svelte";

  import { getSequenceMeta, listSequences } from "#lib/client/index.js";
  import EffectPicker from "#lib/components/sequence/EffectPicker.svelte";
  import EffectSettings from "#lib/components/sequence/EffectSettings.svelte";
  import TransitionField from "#lib/components/sequence/TransitionField.svelte";
  import {
    carryOver,
    DIMENSION_NAMES,
    DIMENSIONS,
    dimensionsOf,
    findEffect,
  } from "#lib/effects.js";
  import { loadPictures, picturesLoaded } from "#lib/pictureEffect.js";
  import { describeRepeats, repeatsOf } from "#lib/repeats.js";
  import { isImported } from "#lib/sequenceProject.js";

  interface Props {
    scenes: Scene[];
    /** Omitted for add mode; provided (pre-fills every field) for edit mode. */
    initial?: Clip;
    /** Used as the default `start_frame` in add mode only. */
    currentFrame: number;
    stepTimeMs: number;
    projectName: string;
    onSave: (clipData: Omit<Clip, "id">) => void;
    /** Whether an effect has been chosen, so the clip can be saved */
    canSubmit: boolean;
    /** How many lights each wire of the layer has, for effects that move along them */
    lights?: number[];
    /** The project's lyrics tracks, for a face to sing */
    lyrics?: { id: string; name: string }[];
  }
  let {
    scenes,
    initial: initialProp,
    currentFrame: currentFrameProp,
    stepTimeMs,
    projectName,
    onSave,
    canSubmit = $bindable(),
    lights = [],
    lyrics = [],
  }: Props = $props();

  // Deliberately captured once, not reactively: this form's whole state model
  // is "seeded from whatever `initial`/`currentFrame` were when it first
  // mounted." The caller (ClipModal) is expected to remount this component
  // (e.g. via `{#key}`) when the edit target changes, rather than this form
  // reactively re-syncing mid-edit and clobbering in-progress user input.
  const initial = untrack(() => initialProp);
  const currentFrame = untrack(() => currentFrameProp);

  // --- timing fields, shared by every kind of clip ---
  let startFrame = $state(initial?.start_frame ?? currentFrame);
  let lengthFrames = $state(initial?.length_frames ?? 100);
  let speed = $state(initial?.speed ?? 1);
  let transitionIn: Transition | undefined = $state($state.snapshot(initial?.transition_in));
  let transitionOut: Transition | undefined = $state($state.snapshot(initial?.transition_out));

  let tab: "effect" | "imported" = $state(
    initial && isImported(initial.effect) ? "imported" : "effect",
  );

  // --- frames from another sequence ---
  const initialImported = initial && isImported(initial.effect) ? initial.effect : undefined;
  let importedSequence = $state(initialImported?.sequence);
  let importedOffset = $state((initialImported?.offset_ms ?? 0) / 1000);
  let sequences: SequenceMeta[] = $state([]);

  onMount(async () => {
    const { data: names = [] } = await listSequences();
    const metas = await Promise.all(
      names.map(async (filename) => (await getSequenceMeta({ path: { filename } })).data),
    );
    // A project can't show what it was baked into
    sequences = metas
      .filter((m) => m !== undefined)
      .filter((m) => m.source_project !== projectName);
  });

  /** Fit a new clip to what's left of the sequence */
  function fitImported() {
    const meta = sequences.find((s) => s.name === importedSequence);
    if (initial || !meta) return;
    const ms = meta.frame_count * meta.step_time_ms - importedOffset * 1000;
    lengthFrames = Math.max(1, Math.ceil(ms / (stepTimeMs * (speed || 1))));
  }
  // --- an effect ---
  const initialEffect = initial && !isImported(initial.effect) ? initial.effect : undefined;
  let effectId = $state(initialEffect?.effect);
  let dimension: Dimension = $state(initialEffect?.dimension ?? "any");
  let params: Record<string, unknown> = $state($state.snapshot(initialEffect?.params) ?? {});
  // "top", "straight", or "scene:" and a scene's name, which can be anything
  let camera = $state(
    initialEffect?.straight_on
      ? "straight"
      : initialEffect?.projection_scene
        ? `scene:${initialEffect.projection_scene}`
        : "top",
  );

  const definition = $derived(effectId ? findEffect(effectId) : undefined);
  const variant = $derived(definition?.variants[dimension]);
  // Effects that only work on each light by themselves have nothing to choose
  const dimensionChoices = $derived.by(() => {
    if (!definition) return [];
    const supported = dimensionsOf(definition);
    if (supported.length === 1 && supported[0] === "any") return [];
    return DIMENSIONS.filter((d) => d !== "any" || supported.includes(d));
  });

  // A picture's length is only known once it's loaded
  $effect(() => {
    if (typeof params.picture === "string" && params.picture)
      void loadPictures([params.picture]);
  });

  /** How the clip repeats, and how long a perfect loop is */
  const loop = $derived.by(() => {
    void $picturesLoaded;
    if (!effectId || !variant) return undefined;
    return describeRepeats(
      repeatsOf(effectId, dimension, params),
      speed,
      stepTimeMs,
      dimension === "1d" ? lights : [],
    );
  });

  /** The nearest length that's a whole number of loops */
  function fitLoop() {
    if (!loop?.frames) return;
    lengthFrames = loop.frames * Math.max(1, Math.round(lengthFrames / loop.frames));
  }

  function pickEffect(effect: EffectDefinition) {
    if (effect.id === effectId) return;
    effectId = effect.id;
    const supported = dimensionsOf(effect);
    if (!supported.includes(dimension)) dimension = effect.preferred ?? supported[0];
    params = effect.variants[dimension]?.defaults() ?? {};
    if (effect.straightOn) camera = "straight";
  }

  function pickDimension(d: Dimension) {
    const next = definition?.variants[d];
    if (!definition || !next || d === dimension) return;
    params = carryOver(definition, $state.snapshot(params), next.defaults());
    dimension = d;
  }

  /** Save the clip. Only does anything while `canSubmit` is true. */
  export function submit() {
    let effect: ClipEffect | undefined;
    if (tab === "imported") {
      if (importedSequence) {
        effect = {
          kind: "imported",
          sequence: importedSequence,
          offset_ms: Math.round(importedOffset * 1000),
        };
      }
    } else if (effectId && variant) {
      effect = {
        kind: "effect",
        effect: effectId,
        dimension,
        params: $state.snapshot(params),
        projection_scene:
          dimension === "2d" && camera.startsWith("scene:") ? camera.slice(6) : null,
        // Left out otherwise, so clips saved before it are unchanged
        ...(dimension === "2d" && camera === "straight" ? { straight_on: true } : {}),
      };
    }
    if (!effect) return;

    // Each fits in the clip, though they can overlap
    const fitted = (t: Transition | undefined) =>
      t && { ...$state.snapshot(t), frames: Math.min(t.frames, lengthFrames) };
    onSave({
      start_frame: startFrame,
      length_frames: lengthFrames,
      speed,
      effect,
      transition_in: fitted(transitionIn),
      transition_out: fitted(transitionOut),
    });
  }

  $effect(() => {
    canSubmit = tab === "imported" ? !!importedSequence : !!variant;
  });
</script>

<div class="flex flex-col gap-2">
  <div class="grid grid-cols-3 gap-2" title="Start and length are in frames">
    <label class="input input-sm">
      <span class="label">Start</span>
      <input type="number" min="0" bind:value={startFrame} />
    </label>
    <label class="input input-sm">
      <span class="label">Length</span>
      <input type="number" min="1" bind:value={lengthFrames} />
    </label>
    <label class="input input-sm">
      <span class="label">Speed</span>
      <input type="number" step="0.1" bind:value={speed} />
    </label>
  </div>

  {#if tab === "effect" && loop}
    <div class="flex items-center gap-2 text-sm opacity-80" aria-live="polite">
      <span class="grow">{loop.text}</span>
      {#if loop.frames && lengthFrames % loop.frames !== 0}
        <button class="btn btn-xs" onclick={fitLoop}>Make the length loop</button>
      {/if}
    </div>
  {/if}

  <div class="tabs tabs-box w-fit">
    <button class="tab" class:tab-active={tab === "effect"} onclick={() => (tab = "effect")}>
      Effect
    </button>
    <button
      class="tab"
      class:tab-active={tab === "imported"}
      onclick={() => (tab = "imported")}>
      Imported
    </button>
  </div>

  {#if tab === "imported"}
    <div class="flex flex-col gap-2">
      <p class="text-sm opacity-70">
        Show another sequence, such as one from xLights, on this layer's lights. Layers above it
        can replace parts of it.
      </p>
      <label class="select select-sm">
        <span class="label">Sequence</span>
        <select bind:value={importedSequence} onchange={fitImported}>
          <option value={undefined}>Choose a sequence</option>
          {#each sequences as s (s.name)}
            <option value={s.name}>{s.name}</option>
          {/each}
        </select>
      </label>
      <label class="input input-sm">
        <span class="label">Start from (s)</span>
        <input
          type="number"
          min="0"
          step="0.1"
          bind:value={importedOffset}
          onchange={fitImported} />
      </label>
    </div>
  {/if}

  {#if tab === "effect"}
    <div class="flex flex-col gap-2">
      <EffectPicker value={effectId} onPick={pickEffect} />

      {#if dimensionChoices.length > 0}
        <div class="join" role="group" aria-label="Where it runs">
          {#each dimensionChoices as d (d)}
            <button
              class="btn btn-sm join-item"
              class:btn-primary={dimension === d}
              aria-pressed={dimension === d}
              disabled={!definition?.variants[d]}
              onclick={() => pickDimension(d)}>
              {DIMENSION_NAMES[d]}
            </button>
          {/each}
        </div>
      {/if}

      {#if variant && dimension === "2d"}
        <label class="select select-sm">
          <span class="label">Camera</span>
          <select bind:value={camera}>
            <option value="top">Top-down</option>
            <option value="straight">Straight on</option>
            {#each scenes as scene (scene.name)}
              <option value={`scene:${scene.name}`}>{scene.name}</option>
            {/each}
          </select>
        </label>
      {/if}

      {#if variant}
        {#key `${effectId}/${dimension}`}
          <EffectSettings settings={variant.settings} bind:params {lyrics} />
        {/key}
      {/if}
    </div>
  {/if}
  <div
    class="border-base-300 flex flex-col gap-2 border-t pt-2"
    role="group"
    aria-labelledby="transitions-heading">
    <span id="transitions-heading" class="text-sm font-semibold">Transitions</span>
    <TransitionField label="In" bind:value={transitionIn} {stepTimeMs} />
    <TransitionField label="Out" bind:value={transitionOut} {stepTimeMs} />
  </div>
</div>
