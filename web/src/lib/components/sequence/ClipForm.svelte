<script lang="ts">
  import type { Pattern, Scene, SequenceMeta } from "#lib/client/index.js";
  import type { Palette } from "#lib/effects2d.js";
  import type { Axis3D } from "#lib/effects3d.js";
  import type { Clip, ClipEffect } from "#lib/sequenceProject.js";

  import { onMount, untrack } from "svelte";

  import { getSequenceMeta, listSequences } from "#lib/client/index.js";
  import PaletteEditor from "#lib/components/sequence/PaletteEditor.svelte";
  import PatternPicker from "#lib/components/test/PatternPicker.svelte";
  import { DEFAULT_FIRE_PALETTE } from "#lib/effects2d.js";
  import {
    EFFECT_2D_NAMES,
    EFFECT_3D_NAMES,
    isEffect2D,
    isEffect3D,
    isImported,
  } from "#lib/sequenceProject.js";
  import { hexToRGB8, rgb8ToHex } from "#lib/utils.js";

  // Reasonable starting gradients for the two new palette-driven effects -
  // arbitrary defaults a user can freely edit via PaletteEditor.
  const DEFAULT_PLASMA_PALETTE: Palette = [
    { color: { r: 10, g: 0, b: 40 } },
    { color: { r: 120, g: 0, b: 180 } },
    { color: { r: 255, g: 80, b: 180 } },
    { color: { r: 255, g: 220, b: 240 } },
  ];
  const DEFAULT_SPIRAL_PALETTE: Palette = [
    { color: { r: 0, g: 0, b: 0 } },
    { color: { r: 255, g: 120, b: 0 } },
    { color: { r: 255, g: 255, b: 200 } },
  ];
  const DEFAULT_SPECTRUM_WASH_PALETTE: Palette = [
    { color: { r: 40, g: 60, b: 255 } },
    { color: { r: 200, g: 0, b: 200 } },
    { color: { r: 255, g: 60, b: 40 } },
  ];
  const DEFAULT_FIREWORKS_PALETTE: Palette = [
    { color: { r: 255, g: 60, b: 60 } },
    { color: { r: 255, g: 220, b: 80 } },
    { color: { r: 120, g: 180, b: 255 } },
  ];
  const DEFAULT_ORBIT_PALETTE: Palette = [
    { color: { r: 0, g: 0, b: 0 } },
    { color: { r: 0, g: 180, b: 255 } },
    { color: { r: 220, g: 255, b: 255 } },
  ];
  const DEFAULT_VOLUMETRIC_NOISE_PALETTE: Palette = [
    { color: { r: 10, g: 10, b: 30 } },
    { color: { r: 100, g: 40, b: 160 } },
    { color: { r: 255, g: 200, b: 120 } },
  ];

  interface Props {
    scenes: Scene[];
    /** Omitted for add mode; provided (pre-fills every field) for edit mode. */
    initial?: Clip;
    /** Used as the default `start_frame` in add mode only. */
    currentFrame: number;
    stepTimeMs: number;
    projectName: string;
    onSave: (clipData: {
      start_frame: number;
      length_frames: number;
      speed: number;
      effect: ClipEffect;
    }) => void;
    /** Whether an effect has been chosen, so the clip can be saved */
    canSubmit: boolean;
  }
  let {
    scenes,
    initial: initialProp,
    currentFrame: currentFrameProp,
    stepTimeMs,
    projectName,
    onSave,
    canSubmit = $bindable(),
  }: Props = $props();

  // Deliberately captured once, not reactively: this form's whole state model
  // is "seeded from whatever `initial`/`currentFrame` were when it first
  // mounted." The caller (ClipModal) is expected to remount this component
  // (e.g. via `{#key}`) when the edit target changes, rather than this form
  // reactively re-syncing mid-edit and clobbering in-progress user input.
  const initial = untrack(() => initialProp);
  const currentFrame = untrack(() => currentFrameProp);

  // --- timing fields, shared across both effect families ---
  let startFrame = $state(initial?.start_frame ?? currentFrame);
  let lengthFrames = $state(initial?.length_frames ?? 100);
  let speed = $state(initial?.speed ?? 1);

  // --- 1D tab state (mirrors TestModel.svelte's Solid/Chase/Pattern/MovingPattern form) ---
  type SequenceType = "solid" | "chase" | "pattern" | "moving_pattern";

  function initial1DType(): SequenceType | undefined {
    if (!initial || isEffect2D(initial.effect)) return undefined;
    const e = initial.effect;
    if ("solid" in e) return "solid";
    if ("chase" in e) return "chase";
    if ("pattern" in e) return "pattern";
    if ("moving_pattern" in e) return "moving_pattern";
    return undefined;
  }

  let tab: "1d" | "2d" | "3d" | "imported" = $state(
    initial && isEffect2D(initial.effect)
      ? "2d"
      : initial && isEffect3D(initial.effect)
        ? "3d"
        : initial && isImported(initial.effect)
          ? "imported"
          : "1d",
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
  let sequenceType: SequenceType | undefined = $state(initial1DType());
  let pattern: Pattern = $state(
    (() => {
      if (initial && !isEffect2D(initial.effect)) {
        const e = initial.effect;
        if ("pattern" in e) return e.pattern;
        if ("moving_pattern" in e) return e.moving_pattern;
      }
      return "spectral" as Pattern;
    })(),
  );
  let color = $state(
    (() => {
      if (initial && !isEffect2D(initial.effect)) {
        const e = initial.effect;
        if ("solid" in e) return rgb8ToHex(e.solid);
        if ("chase" in e) return rgb8ToHex(e.chase.color);
      }
      return "#ff0000";
    })(),
  );
  let width = $state(
    initial && !isEffect2D(initial.effect) && "chase" in initial.effect
      ? initial.effect.chase.width
      : 1,
  );

  function build1DEffect(): ClipEffect | undefined {
    switch (sequenceType) {
      case "solid":
        return { solid: hexToRGB8(color) };
      case "chase":
        return { chase: { color: hexToRGB8(color), width } };
      case "pattern":
        return { pattern };
      case "moving_pattern":
        return { moving_pattern: pattern };
      default:
        return undefined;
    }
  }

  // --- 2D tab state ---
  type Effect2DType =
    | "rain"
    | "puddles"
    | "fire"
    | "explosion"
    | "plasma"
    | "ripples"
    | "twinkle"
    | "spiral"
    | "bars"
    | "meteors"
    | "vu_bars"
    | "beat_strobe"
    | "spectrum_wash"
    | "fireworks"
    | "lightning";

  function initial2D() {
    if (initial && isEffect2D(initial.effect)) return initial.effect;
    return undefined;
  }
  const initialEffect2D = initial2D();

  let effect2DType: Effect2DType | undefined = $state(initialEffect2D?.effect);
  let projectionScene: string = $state(initialEffect2D?.projection_scene ?? "");
  let fgColor = $state(
    initialEffect2D?.effect === "rain" ||
      initialEffect2D?.effect === "puddles" ||
      initialEffect2D?.effect === "explosion" ||
      initialEffect2D?.effect === "ripples" ||
      initialEffect2D?.effect === "twinkle" ||
      initialEffect2D?.effect === "bars" ||
      initialEffect2D?.effect === "meteors" ||
      initialEffect2D?.effect === "beat_strobe"
      ? rgb8ToHex(initialEffect2D.params.color)
      : "#ff0000",
  );
  let bgColor = $state(
    initialEffect2D?.effect === "rain" ||
      initialEffect2D?.effect === "puddles" ||
      initialEffect2D?.effect === "explosion" ||
      initialEffect2D?.effect === "ripples" ||
      initialEffect2D?.effect === "twinkle" ||
      initialEffect2D?.effect === "bars" ||
      initialEffect2D?.effect === "meteors" ||
      initialEffect2D?.effect === "beat_strobe"
      ? rgb8ToHex(initialEffect2D.params.background)
      : "#000000",
  );
  let density = $state(
    initialEffect2D?.effect === "rain"
      ? initialEffect2D.params.density
      : initialEffect2D?.effect === "twinkle"
        ? initialEffect2D.params.density
        : 0.3,
  );
  function hasSpeedParam(
    effect: typeof initialEffect2D,
  ): effect is Exclude<typeof initialEffect2D, undefined> & { params: { speed: number } } {
    return (
      !!effect &&
      effect.effect !== "twinkle" &&
      effect.effect !== "vu_bars" &&
      effect.effect !== "beat_strobe" &&
      effect.effect !== "spectrum_wash" &&
      effect.effect !== "lightning"
    );
  }
  let speed2D = $state(hasSpeedParam(initialEffect2D) ? initialEffect2D.params.speed : 1);
  let ripple = $state(
    initialEffect2D?.effect === "puddles" ? initialEffect2D.params.ripple : 0.05,
  );
  let intensity = $state(
    initialEffect2D?.effect === "fire" ? initialEffect2D.params.intensity : 1,
  );
  let ringWidth = $state(
    initialEffect2D?.effect === "explosion"
      ? initialEffect2D.params.width
      : initialEffect2D?.effect === "ripples"
        ? initialEffect2D.params.width
        : initialEffect2D?.effect === "meteors"
          ? initialEffect2D.params.width
          : 0.1,
  );
  let firePalette: Palette = $state(
    initialEffect2D?.effect === "fire" ? initialEffect2D.params.palette : DEFAULT_FIRE_PALETTE,
  );

  let plasmaPalette: Palette = $state(
    initialEffect2D?.effect === "plasma"
      ? initialEffect2D.params.palette
      : DEFAULT_PLASMA_PALETTE,
  );
  let plasmaScale = $state(
    initialEffect2D?.effect === "plasma" ? initialEffect2D.params.scale : 3,
  );

  let rippleSpawnInterval = $state(
    initialEffect2D?.effect === "ripples" ? initialEffect2D.params.spawnInterval : 1.5,
  );
  let rippleOriginMode: "fixed" | "random" = $state(
    initialEffect2D?.effect === "ripples" ? initialEffect2D.params.originMode : "fixed",
  );

  let twinkleRate = $state(
    initialEffect2D?.effect === "twinkle" ? initialEffect2D.params.rate : 4,
  );

  let spiralPalette: Palette = $state(
    initialEffect2D?.effect === "spiral"
      ? initialEffect2D.params.palette
      : DEFAULT_SPIRAL_PALETTE,
  );
  let spiralArmCount = $state(
    initialEffect2D?.effect === "spiral" ? initialEffect2D.params.armCount : 6,
  );
  let spiralRadialFalloff = $state(
    initialEffect2D?.effect === "spiral" ? initialEffect2D.params.radialFalloff : 0.3,
  );

  let barsAxis: "u" | "v" = $state(
    initialEffect2D?.effect === "bars" ? initialEffect2D.params.axis : "u",
  );
  let barsCount = $state(initialEffect2D?.effect === "bars" ? initialEffect2D.params.count : 4);
  let barsSoftness = $state(
    initialEffect2D?.effect === "bars" ? initialEffect2D.params.softness : 0.05,
  );
  let barsDirection: 1 | -1 = $state(
    initialEffect2D?.effect === "bars" ? initialEffect2D.params.direction : 1,
  );

  let meteorSpawnInterval = $state(
    initialEffect2D?.effect === "meteors" ? initialEffect2D.params.spawnInterval : 0.6,
  );
  let meteorDirectionU = $state(
    initialEffect2D?.effect === "meteors" ? initialEffect2D.params.direction.u : 0,
  );
  let meteorDirectionV = $state(
    initialEffect2D?.effect === "meteors" ? initialEffect2D.params.direction.v : 1,
  );
  let meteorTrailDuration = $state(
    initialEffect2D?.effect === "meteors" ? initialEffect2D.params.trailDuration : 0.4,
  );

  let vuBassColor = $state(
    initialEffect2D?.effect === "vu_bars"
      ? rgb8ToHex(initialEffect2D.params.bassColor)
      : "#ff0000",
  );
  let vuMidColor = $state(
    initialEffect2D?.effect === "vu_bars"
      ? rgb8ToHex(initialEffect2D.params.midColor)
      : "#00ff00",
  );
  let vuTrebleColor = $state(
    initialEffect2D?.effect === "vu_bars"
      ? rgb8ToHex(initialEffect2D.params.trebleColor)
      : "#0080ff",
  );

  let beatStrobeDecay = $state(
    initialEffect2D?.effect === "beat_strobe" ? initialEffect2D.params.decay : 0.3,
  );

  let spectrumWashPalette: Palette = $state(
    initialEffect2D?.effect === "spectrum_wash"
      ? initialEffect2D.params.palette
      : DEFAULT_SPECTRUM_WASH_PALETTE,
  );
  let spectrumWashSensitivity = $state(
    initialEffect2D?.effect === "spectrum_wash" ? initialEffect2D.params.sensitivity : 1,
  );

  let fireworksPalette: Palette = $state(
    initialEffect2D?.effect === "fireworks"
      ? initialEffect2D.params.palette
      : DEFAULT_FIREWORKS_PALETTE,
  );
  let fireworksSpawnInterval = $state(
    initialEffect2D?.effect === "fireworks" ? initialEffect2D.params.spawnInterval : 1.2,
  );
  let fireworksParticleCount = $state(
    initialEffect2D?.effect === "fireworks" ? initialEffect2D.params.particleCount : 40,
  );
  let fireworksGravity = $state(
    initialEffect2D?.effect === "fireworks" ? initialEffect2D.params.gravity : 0.6,
  );
  let fireworksTrailDuration = $state(
    initialEffect2D?.effect === "fireworks" ? initialEffect2D.params.trailDuration : 0.6,
  );

  let lightningSpawnInterval = $state(
    initialEffect2D?.effect === "lightning" ? initialEffect2D.params.spawnInterval : 2,
  );
  let lightningFlashDuration = $state(
    initialEffect2D?.effect === "lightning" ? initialEffect2D.params.flashDuration : 0.15,
  );
  let lightningSegments = $state(
    initialEffect2D?.effect === "lightning" ? initialEffect2D.params.segments : 8,
  );
  let lightningBranchCount = $state(
    initialEffect2D?.effect === "lightning" ? initialEffect2D.params.branchCount : 2,
  );

  // --- 3D tab state ---
  type Effect3DType = "rain3d" | "shockwave3d" | "orbit3d" | "volumetric_noise";

  function initial3D() {
    if (initial && isEffect3D(initial.effect)) return initial.effect;
    return undefined;
  }
  const initialEffect3D = initial3D();

  let effect3DType: Effect3DType | undefined = $state(initialEffect3D?.effect);

  let fgColor3D = $state(
    initialEffect3D?.effect === "rain3d" || initialEffect3D?.effect === "shockwave3d"
      ? rgb8ToHex(initialEffect3D.params.color)
      : "#ff0000",
  );
  let bgColor3D = $state(
    initialEffect3D?.effect === "rain3d" || initialEffect3D?.effect === "shockwave3d"
      ? rgb8ToHex(initialEffect3D.params.background)
      : "#000000",
  );
  let speed3D = $state(
    initialEffect3D && initialEffect3D.effect !== "volumetric_noise"
      ? initialEffect3D.params.speed
      : 1,
  );
  let scale3D = $state(
    initialEffect3D?.effect === "rain3d"
      ? initialEffect3D.params.scale
      : initialEffect3D?.effect === "volumetric_noise"
        ? initialEffect3D.params.scale
        : 3,
  );
  let density3D = $state(
    initialEffect3D?.effect === "rain3d" ? initialEffect3D.params.density : 0.3,
  );
  let axis3D: Axis3D = $state(
    initialEffect3D?.effect === "rain3d" || initialEffect3D?.effect === "orbit3d"
      ? initialEffect3D.params.axis
      : "z",
  );
  let ringWidth3D = $state(
    initialEffect3D?.effect === "shockwave3d" ? initialEffect3D.params.width : 0.5,
  );
  let originX3D = $state(
    initialEffect3D?.effect === "shockwave3d" ? initialEffect3D.params.origin.x : 0,
  );
  let originY3D = $state(
    initialEffect3D?.effect === "shockwave3d" ? initialEffect3D.params.origin.y : 0,
  );
  let originZ3D = $state(
    initialEffect3D?.effect === "shockwave3d" ? initialEffect3D.params.origin.z : 0,
  );
  let orbitPalette: Palette = $state(
    initialEffect3D?.effect === "orbit3d"
      ? initialEffect3D.params.palette
      : DEFAULT_ORBIT_PALETTE,
  );
  let orbitArmCount = $state(
    initialEffect3D?.effect === "orbit3d" ? initialEffect3D.params.armCount : 4,
  );
  let orbitCenterX = $state(
    initialEffect3D?.effect === "orbit3d" ? initialEffect3D.params.center.x : 0,
  );
  let orbitCenterY = $state(
    initialEffect3D?.effect === "orbit3d" ? initialEffect3D.params.center.y : 0,
  );
  let orbitCenterZ = $state(
    initialEffect3D?.effect === "orbit3d" ? initialEffect3D.params.center.z : 0,
  );
  let volumetricNoisePalette: Palette = $state(
    initialEffect3D?.effect === "volumetric_noise"
      ? initialEffect3D.params.palette
      : DEFAULT_VOLUMETRIC_NOISE_PALETTE,
  );

  function build3DEffect(): ClipEffect | undefined {
    if (!effect3DType) return undefined;

    switch (effect3DType) {
      case "rain3d":
        return {
          kind: "effect3d",
          effect: "rain3d",
          params: {
            color: hexToRGB8(fgColor3D),
            background: hexToRGB8(bgColor3D),
            axis: axis3D,
            density: density3D,
            speed: speed3D,
            scale: scale3D,
          },
        };
      case "shockwave3d":
        return {
          kind: "effect3d",
          effect: "shockwave3d",
          params: {
            origin: { x: originX3D, y: originY3D, z: originZ3D },
            color: hexToRGB8(fgColor3D),
            background: hexToRGB8(bgColor3D),
            speed: speed3D,
            width: ringWidth3D,
          },
        };
      case "orbit3d":
        return {
          kind: "effect3d",
          effect: "orbit3d",
          params: {
            palette: orbitPalette,
            axis: axis3D,
            center: { x: orbitCenterX, y: orbitCenterY, z: orbitCenterZ },
            armCount: orbitArmCount,
            speed: speed3D,
          },
        };
      case "volumetric_noise":
        return {
          kind: "effect3d",
          effect: "volumetric_noise",
          params: { palette: volumetricNoisePalette, scale: scale3D, speed: speed3D },
        };
    }
  }

  function build2DEffect(): ClipEffect | undefined {
    if (!effect2DType) return undefined;

    const projection_scene = projectionScene || null;
    const fg = hexToRGB8(fgColor);
    const bg = hexToRGB8(bgColor);

    switch (effect2DType) {
      case "rain":
        return {
          kind: "effect2d",
          effect: "rain",
          projection_scene,
          params: { color: fg, background: bg, density, speed: speed2D },
        };
      case "puddles":
        return {
          kind: "effect2d",
          effect: "puddles",
          projection_scene,
          params: { color: fg, background: bg, speed: speed2D, ripple },
        };
      case "fire":
        return {
          kind: "effect2d",
          effect: "fire",
          projection_scene,
          params: { intensity, speed: speed2D, palette: firePalette },
        };
      case "explosion":
        return {
          kind: "effect2d",
          effect: "explosion",
          projection_scene,
          params: {
            origin: { u: 0.5, v: 0.5 },
            color: fg,
            background: bg,
            speed: speed2D,
            width: ringWidth,
          },
        };
      case "plasma":
        return {
          kind: "effect2d",
          effect: "plasma",
          projection_scene,
          params: { palette: plasmaPalette, scale: plasmaScale, speed: speed2D },
        };
      case "ripples":
        return {
          kind: "effect2d",
          effect: "ripples",
          projection_scene,
          params: {
            color: fg,
            background: bg,
            spawnInterval: rippleSpawnInterval,
            speed: speed2D,
            width: ringWidth,
            originMode: rippleOriginMode,
            origin: { u: 0.5, v: 0.5 },
            seed: 1,
          },
        };
      case "twinkle":
        return {
          kind: "effect2d",
          effect: "twinkle",
          projection_scene,
          params: { color: fg, background: bg, density, rate: twinkleRate },
        };
      case "spiral":
        return {
          kind: "effect2d",
          effect: "spiral",
          projection_scene,
          params: {
            palette: spiralPalette,
            armCount: spiralArmCount,
            speed: speed2D,
            radialFalloff: spiralRadialFalloff,
          },
        };
      case "bars":
        return {
          kind: "effect2d",
          effect: "bars",
          projection_scene,
          params: {
            color: fg,
            background: bg,
            axis: barsAxis,
            count: barsCount,
            softness: barsSoftness,
            speed: speed2D,
            direction: barsDirection,
          },
        };
      case "meteors":
        return {
          kind: "effect2d",
          effect: "meteors",
          projection_scene,
          params: {
            color: fg,
            background: bg,
            spawnInterval: meteorSpawnInterval,
            direction: { u: meteorDirectionU, v: meteorDirectionV },
            speed: speed2D,
            trailDuration: meteorTrailDuration,
            width: ringWidth,
            seed: 1,
          },
        };
      case "vu_bars":
        return {
          kind: "effect2d",
          effect: "vu_bars",
          projection_scene,
          params: {
            bassColor: hexToRGB8(vuBassColor),
            midColor: hexToRGB8(vuMidColor),
            trebleColor: hexToRGB8(vuTrebleColor),
            background: bg,
          },
        };
      case "beat_strobe":
        return {
          kind: "effect2d",
          effect: "beat_strobe",
          projection_scene,
          params: { color: fg, background: bg, decay: beatStrobeDecay },
        };
      case "spectrum_wash":
        return {
          kind: "effect2d",
          effect: "spectrum_wash",
          projection_scene,
          params: { palette: spectrumWashPalette, sensitivity: spectrumWashSensitivity },
        };
      case "fireworks":
        return {
          kind: "effect2d",
          effect: "fireworks",
          projection_scene,
          params: {
            palette: fireworksPalette,
            background: bg,
            spawnInterval: fireworksSpawnInterval,
            particleCount: fireworksParticleCount,
            speed: speed2D,
            gravity: fireworksGravity,
            trailDuration: fireworksTrailDuration,
            width: ringWidth,
            seed: 1,
          },
        };
      case "lightning":
        return {
          kind: "effect2d",
          effect: "lightning",
          projection_scene,
          params: {
            color: fg,
            background: bg,
            spawnInterval: lightningSpawnInterval,
            flashDuration: lightningFlashDuration,
            width: ringWidth,
            segments: lightningSegments,
            branchCount: lightningBranchCount,
            seed: 1,
          },
        };
    }
  }

  /** Save the clip. Only does anything while `canSubmit` is true. */
  export function submit() {
    const effect =
      tab === "1d"
        ? build1DEffect()
        : tab === "2d"
          ? build2DEffect()
          : tab === "3d"
            ? build3DEffect()
            : importedSequence && {
                kind: "imported" as const,
                sequence: importedSequence,
                offset_ms: Math.round(importedOffset * 1000),
              };
    if (!effect) return;

    onSave({ start_frame: startFrame, length_frames: lengthFrames, speed, effect });
  }

  $effect(() => {
    canSubmit =
      tab === "1d"
        ? !!sequenceType
        : tab === "2d"
          ? !!effect2DType
          : tab === "3d"
            ? !!effect3DType
            : !!importedSequence;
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

  <div class="tabs tabs-box w-fit">
    <button
      class="tab"
      class:tab-active={tab === "1d"}
      onclick={() => {
        tab = "1d";
      }}>
      1D Effects
    </button>
    <button
      class="tab"
      class:tab-active={tab === "2d"}
      onclick={() => {
        tab = "2d";
      }}>
      2D Effects
    </button>
    <button
      class="tab"
      class:tab-active={tab === "3d"}
      onclick={() => {
        tab = "3d";
      }}>
      3D Effects
    </button>
    <button
      class="tab"
      class:tab-active={tab === "imported"}
      onclick={() => {
        tab = "imported";
      }}>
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

  {#if tab === "1d"}
    <div class="flex flex-col gap-2">
      <label class="select select-sm">
        <span class="label">Effect</span>
        <select bind:value={sequenceType}>
          <option value={undefined}>Choose an effect</option>
          <option value="solid">Solid</option>
          <option value="chase">Chase</option>
          <option value="pattern">Pattern</option>
          <option value="moving_pattern">Moving Pattern</option>
        </select>
      </label>

      {#if sequenceType == "solid" || sequenceType == "chase"}
        <label class="input input-sm cursor-pointer">
          <span class="label">Color</span>
          <input type="color" bind:value={color} />
        </label>
      {/if}

      {#if sequenceType == "chase"}
        <label class="input input-sm cursor-pointer">
          <span class="label">Width</span>
          <input type="number" min="1" bind:value={width} />
        </label>
      {/if}

      {#if sequenceType == "pattern" || sequenceType == "moving_pattern"}
        <PatternPicker bind:pattern />
      {/if}
    </div>
  {:else if tab === "2d"}
    <div class="flex flex-col gap-2">
      <label class="select select-sm">
        <span class="label">Effect</span>
        <select bind:value={effect2DType}>
          <option value={undefined}>Choose an effect</option>
          {#each Object.entries(EFFECT_2D_NAMES) as [value, label] (value)}
            <option {value}>{label}</option>
          {/each}
        </select>
      </label>

      <label class="select select-sm">
        <span class="label">Projection</span>
        <select bind:value={projectionScene}>
          <option value="">Top-down (default)</option>
          {#each scenes as scene (scene.name)}
            <option value={scene.name}>{scene.name}</option>
          {/each}
        </select>
      </label>

      {#if effect2DType === "rain" || effect2DType === "puddles" || effect2DType === "explosion" || effect2DType === "ripples" || effect2DType === "twinkle" || effect2DType === "bars" || effect2DType === "meteors" || effect2DType === "beat_strobe" || effect2DType === "lightning"}
        <label class="input input-sm cursor-pointer">
          <span class="label">Color</span>
          <input type="color" bind:value={fgColor} />
        </label>
        <label class="input input-sm cursor-pointer">
          <span class="label">Background</span>
          <input type="color" bind:value={bgColor} />
        </label>
      {/if}

      {#if effect2DType === "vu_bars"}
        <label class="input input-sm cursor-pointer">
          <span class="label">Bass Color</span>
          <input type="color" bind:value={vuBassColor} />
        </label>
        <label class="input input-sm cursor-pointer">
          <span class="label">Mid Color</span>
          <input type="color" bind:value={vuMidColor} />
        </label>
        <label class="input input-sm cursor-pointer">
          <span class="label">Treble Color</span>
          <input type="color" bind:value={vuTrebleColor} />
        </label>
        <label class="input input-sm cursor-pointer">
          <span class="label">Background</span>
          <input type="color" bind:value={bgColor} />
        </label>
      {/if}

      {#if effect2DType === "rain" || effect2DType === "twinkle"}
        <label class="input input-sm">
          <span class="label">Density</span>
          <input type="number" min="0" max="1" step="0.05" bind:value={density} />
        </label>
      {/if}

      {#if effect2DType === "puddles"}
        <label class="input input-sm">
          <span class="label">Ripple</span>
          <input type="number" min="0" max="1" step="0.01" bind:value={ripple} />
        </label>
      {/if}

      {#if effect2DType === "fire"}
        <label class="input input-sm">
          <span class="label">Intensity</span>
          <input type="number" min="0" max="1" step="0.05" bind:value={intensity} />
        </label>
        <PaletteEditor bind:palette={firePalette} />
      {/if}

      {#if effect2DType === "explosion" || effect2DType === "ripples"}
        <label class="input input-sm">
          <span class="label">Ring Width</span>
          <input type="number" min="0.01" max="1" step="0.01" bind:value={ringWidth} />
        </label>
      {/if}

      {#if effect2DType === "plasma"}
        <label class="input input-sm">
          <span class="label">Scale</span>
          <input type="number" min="0.1" step="0.1" bind:value={plasmaScale} />
        </label>
        <PaletteEditor bind:palette={plasmaPalette} />
      {/if}

      {#if effect2DType === "ripples"}
        <label class="input input-sm">
          <span class="label">Spawn Interval (s)</span>
          <input type="number" min="0.05" step="0.05" bind:value={rippleSpawnInterval} />
        </label>
        <label class="select select-sm">
          <span class="label">Origin</span>
          <select bind:value={rippleOriginMode}>
            <option value="fixed">Fixed (center)</option>
            <option value="random">Random</option>
          </select>
        </label>
      {/if}

      {#if effect2DType === "twinkle"}
        <label class="input input-sm">
          <span class="label">Flicker Rate (Hz)</span>
          <input type="number" min="0.1" step="0.1" bind:value={twinkleRate} />
        </label>
      {/if}

      {#if effect2DType === "spiral"}
        <label class="input input-sm">
          <span class="label">Arm Count</span>
          <input type="number" min="1" step="1" bind:value={spiralArmCount} />
        </label>
        <label class="input input-sm">
          <span class="label">Radial Falloff</span>
          <input type="number" min="0" max="1" step="0.05" bind:value={spiralRadialFalloff} />
        </label>
        <PaletteEditor bind:palette={spiralPalette} />
      {/if}

      {#if effect2DType === "bars"}
        <label class="select select-sm">
          <span class="label">Axis</span>
          <select bind:value={barsAxis}>
            <option value="u">Horizontal (u)</option>
            <option value="v">Vertical (v)</option>
          </select>
        </label>
        <label class="input input-sm">
          <span class="label">Bar Count</span>
          <input type="number" min="1" step="1" bind:value={barsCount} />
        </label>
        <label class="input input-sm">
          <span class="label">Edge Softness</span>
          <input type="number" min="0" max="0.5" step="0.01" bind:value={barsSoftness} />
        </label>
        <label class="select select-sm">
          <span class="label">Direction</span>
          <select bind:value={barsDirection}>
            <option value={1}>Forward</option>
            <option value={-1}>Reverse</option>
          </select>
        </label>
      {/if}

      {#if effect2DType === "meteors"}
        <label class="input input-sm">
          <span class="label">Spawn Interval (s)</span>
          <input type="number" min="0.05" step="0.05" bind:value={meteorSpawnInterval} />
        </label>
        <div class="grid grid-cols-2 gap-2">
          <label class="input input-sm">
            <span class="label">Direction U</span>
            <input type="number" step="0.1" bind:value={meteorDirectionU} />
          </label>
          <label class="input input-sm">
            <span class="label">Direction V</span>
            <input type="number" step="0.1" bind:value={meteorDirectionV} />
          </label>
        </div>
        <label class="input input-sm">
          <span class="label">Trail Duration (s)</span>
          <input type="number" min="0.05" step="0.05" bind:value={meteorTrailDuration} />
        </label>
        <label class="input input-sm">
          <span class="label">Trail Width</span>
          <input type="number" min="0.01" max="1" step="0.01" bind:value={ringWidth} />
        </label>
      {/if}

      {#if effect2DType === "beat_strobe"}
        <label class="input input-sm">
          <span class="label">Decay (s)</span>
          <input type="number" min="0.01" step="0.05" bind:value={beatStrobeDecay} />
        </label>
      {/if}

      {#if effect2DType === "spectrum_wash"}
        <label class="input input-sm">
          <span class="label">Sensitivity</span>
          <input
            type="number"
            min="0"
            max="2"
            step="0.05"
            bind:value={spectrumWashSensitivity} />
        </label>
        <PaletteEditor bind:palette={spectrumWashPalette} />
      {/if}

      {#if effect2DType === "fireworks"}
        <label class="input input-sm">
          <span class="label">Spawn Interval (s)</span>
          <input type="number" min="0.1" step="0.1" bind:value={fireworksSpawnInterval} />
        </label>
        <label class="input input-sm">
          <span class="label">Particles per Burst</span>
          <input type="number" min="1" step="1" bind:value={fireworksParticleCount} />
        </label>
        <label class="input input-sm">
          <span class="label">Gravity</span>
          <input type="number" min="0" step="0.05" bind:value={fireworksGravity} />
        </label>
        <label class="input input-sm">
          <span class="label">Trail Duration (s)</span>
          <input type="number" min="0.05" step="0.05" bind:value={fireworksTrailDuration} />
        </label>
        <label class="input input-sm">
          <span class="label">Trail Width</span>
          <input type="number" min="0.01" max="1" step="0.01" bind:value={ringWidth} />
        </label>
        <PaletteEditor bind:palette={fireworksPalette} />
      {/if}

      {#if effect2DType === "lightning"}
        <label class="input input-sm">
          <span class="label">Spawn Interval (s)</span>
          <input type="number" min="0.1" step="0.1" bind:value={lightningSpawnInterval} />
        </label>
        <label class="input input-sm">
          <span class="label">Flash Duration (s)</span>
          <input type="number" min="0.01" step="0.01" bind:value={lightningFlashDuration} />
        </label>
        <label class="input input-sm">
          <span class="label">Segments</span>
          <input type="number" min="2" step="1" bind:value={lightningSegments} />
        </label>
        <label class="input input-sm">
          <span class="label">Branch Count</span>
          <input type="number" min="0" step="1" bind:value={lightningBranchCount} />
        </label>
        <label class="input input-sm">
          <span class="label">Bolt Width</span>
          <input type="number" min="0.01" max="1" step="0.01" bind:value={ringWidth} />
        </label>
      {/if}

      {#if effect2DType === "rain" || effect2DType === "puddles" || effect2DType === "fire" || effect2DType === "explosion" || effect2DType === "plasma" || effect2DType === "ripples" || effect2DType === "spiral" || effect2DType === "bars" || effect2DType === "meteors" || effect2DType === "fireworks"}
        <label class="input input-sm">
          <span class="label">Speed</span>
          <input type="number" min="0" step="0.1" bind:value={speed2D} />
        </label>
      {/if}
    </div>
  {:else if tab === "3d"}
    <div class="flex flex-col gap-2">
      <p class="text-sm opacity-70">
        3D effects sample each node's real world position directly - no camera projection, so
        they look the same from every saved scene.
      </p>

      <label class="select select-sm">
        <span class="label">Effect</span>
        <select bind:value={effect3DType}>
          <option value={undefined}>Choose an effect</option>
          {#each Object.entries(EFFECT_3D_NAMES) as [value, label] (value)}
            <option {value}>{label}</option>
          {/each}
        </select>
      </label>

      {#if effect3DType === "rain3d" || effect3DType === "shockwave3d"}
        <label class="input input-sm cursor-pointer">
          <span class="label">Color</span>
          <input type="color" bind:value={fgColor3D} />
        </label>
        <label class="input input-sm cursor-pointer">
          <span class="label">Background</span>
          <input type="color" bind:value={bgColor3D} />
        </label>
      {/if}

      {#if effect3DType === "rain3d"}
        <label class="select select-sm">
          <span class="label">Falls Along Axis</span>
          <select bind:value={axis3D}>
            <option value="x">X</option>
            <option value="y">Y</option>
            <option value="z">Z</option>
          </select>
        </label>
        <label class="input input-sm">
          <span class="label">Density</span>
          <input type="number" min="0" max="1" step="0.05" bind:value={density3D} />
        </label>
        <label class="input input-sm">
          <span class="label">Scale</span>
          <input type="number" min="0.01" step="0.1" bind:value={scale3D} />
        </label>
      {/if}

      {#if effect3DType === "shockwave3d"}
        <div class="grid grid-cols-3 gap-2">
          <label class="input input-sm">
            <span class="label">Origin X (m)</span>
            <input type="number" step="0.1" bind:value={originX3D} />
          </label>
          <label class="input input-sm">
            <span class="label">Origin Y (m)</span>
            <input type="number" step="0.1" bind:value={originY3D} />
          </label>
          <label class="input input-sm">
            <span class="label">Origin Z (m)</span>
            <input type="number" step="0.1" bind:value={originZ3D} />
          </label>
        </div>
        <label class="input input-sm">
          <span class="label">Shell Width (m)</span>
          <input type="number" min="0.01" step="0.1" bind:value={ringWidth3D} />
        </label>
      {/if}

      {#if effect3DType === "orbit3d"}
        <label class="select select-sm">
          <span class="label">Rotation Axis</span>
          <select bind:value={axis3D}>
            <option value="x">X</option>
            <option value="y">Y</option>
            <option value="z">Z</option>
          </select>
        </label>
        <div class="grid grid-cols-3 gap-2">
          <label class="input input-sm">
            <span class="label">Center X (m)</span>
            <input type="number" step="0.1" bind:value={orbitCenterX} />
          </label>
          <label class="input input-sm">
            <span class="label">Center Y (m)</span>
            <input type="number" step="0.1" bind:value={orbitCenterY} />
          </label>
          <label class="input input-sm">
            <span class="label">Center Z (m)</span>
            <input type="number" step="0.1" bind:value={orbitCenterZ} />
          </label>
        </div>
        <label class="input input-sm">
          <span class="label">Arm Count</span>
          <input type="number" min="1" step="1" bind:value={orbitArmCount} />
        </label>
        <PaletteEditor bind:palette={orbitPalette} />
      {/if}

      {#if effect3DType === "volumetric_noise"}
        <label class="input input-sm">
          <span class="label">Scale</span>
          <input type="number" min="0.01" step="0.1" bind:value={scale3D} />
        </label>
        <PaletteEditor bind:palette={volumetricNoisePalette} />
      {/if}

      {#if effect3DType === "rain3d" || effect3DType === "shockwave3d" || effect3DType === "orbit3d" || effect3DType === "volumetric_noise"}
        <label class="input input-sm">
          <span class="label">Speed</span>
          <input type="number" min="0" step="0.1" bind:value={speed3D} />
        </label>
      {/if}
    </div>
  {/if}
</div>
