<!-- The layout view's tools: tracing, moving and turning, snapping, and what's shown -->
<script lang="ts">
  import PhArrowsOutCardinal from "~icons/ph/arrows-out-cardinal";
  import PhBackspaceDuotone from "~icons/ph/backspace-duotone";
  import PhCheckFatDuotone from "~icons/ph/check-fat-duotone";
  import PhCornersOut from "~icons/ph/corners-out";
  import PhHouseLineDuotone from "~icons/ph/house-line-duotone";
  import PhMagnetDuotone from "~icons/ph/magnet-duotone";
  import PhPathDuotone from "~icons/ph/path-duotone";
  import PhPencilLineDuotone from "~icons/ph/pencil-line-duotone";
  import PhRepeatDuotone from "~icons/ph/repeat-duotone";
  import PhShapesDuotone from "~icons/ph/shapes-duotone";
  import PhXBold from "~icons/ph/x-bold";

  type Mode = "translate" | "rotate" | "shape";

  let {
    tracing,
    canFinish,
    onRemoveLast,
    onCancel,
    onFinish,
    canTrace,
    onTrace,
    mode,
    onMode,
    hasShape,
    snap = $bindable(),
    showOrder = $bindable(),
    stick = $bindable(),
    canStick,
    selected,
    onZoom,
  }: {
    /** The points clicked so far, while tracing */
    tracing: { points: unknown[] } | undefined;
    canFinish: boolean;
    onRemoveLast: () => void;
    onCancel: () => void;
    onFinish: () => void;
    /** Whether there's a house to trace on */
    canTrace: boolean;
    onTrace: () => void;
    mode: Mode;
    onMode: (mode: Mode) => void;
    /** Whether the model chosen has a shape to change */
    hasShape: boolean;
    snap: boolean;
    showOrder: boolean;
    stick: boolean;
    /** Whether the shape's points can be stuck to the house */
    canStick: boolean;
    /** Whether a model's chosen, to zoom to it rather than everything */
    selected: boolean;
    onZoom: () => void;
  } = $props();

  const MODES = [
    { value: "translate", label: "Move", Icon: PhArrowsOutCardinal },
    { value: "rotate", label: "Turn", Icon: PhRepeatDuotone },
    { value: "shape", label: "Shape", Icon: PhShapesDuotone },
  ] as const;
</script>

<div class="flex flex-wrap items-center gap-2">
  {#if tracing}
    <button class="btn btn-xs" disabled={tracing.points.length === 0} onclick={onRemoveLast}>
      <PhBackspaceDuotone />
      Remove last point
    </button>
    <button class="btn btn-xs" onclick={onCancel}>
      <PhXBold />
      Cancel
    </button>
    <button class="btn btn-primary btn-xs" disabled={!canFinish} onclick={onFinish}>
      <PhCheckFatDuotone />
      Finish
    </button>
  {:else}
    {#if canTrace}
      <button
        class="btn btn-xs"
        title="Make a line by clicking along the house"
        onclick={onTrace}>
        <PhPencilLineDuotone />
        Trace
      </button>
    {/if}
    <div class="join">
      {#each MODES as { value, label, Icon } (value)}
        {#if value !== "shape" || hasShape}
          <button
            class="btn btn-xs join-item"
            class:btn-active={mode === value}
            aria-pressed={mode === value}
            onclick={() => onMode(value)}>
            <Icon />
            {label}
          </button>
        {/if}
      {/each}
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
    <button class="btn btn-xs" onclick={onZoom}>
      <PhCornersOut />
      {selected ? "Zoom to model" : "Zoom to fit"}
    </button>
    {#if canStick}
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
  {/if}
</div>
