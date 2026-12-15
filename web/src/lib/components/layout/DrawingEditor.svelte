<script lang="ts">
  import type { Drawing, DrawnLight, Square } from "#lib/shapes/drawing.js";

  import PhArrowLineDownDuotone from "~icons/ph/arrow-line-down-duotone";
  import PhArrowLineUpDuotone from "~icons/ph/arrow-line-up-duotone";
  import PhArrowsLeftRight from "~icons/ph/arrows-left-right";
  import PhCaretLeftDuotone from "~icons/ph/caret-left-duotone";
  import PhCaretRightDuotone from "~icons/ph/caret-right-duotone";
  import PhCopyDuotone from "~icons/ph/copy-duotone";
  import PhEraserDuotone from "~icons/ph/eraser-duotone";
  import PhPencilSimpleDuotone from "~icons/ph/pencil-simple-duotone";
  import PhSelection from "~icons/ph/selection";
  import PhXBold from "~icons/ph/x-bold";

  import { MathUtils } from "three";

  import NumberField from "#lib/components/layout/NumberField.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import {
    addLights,
    copyLights,
    drawingBounds,
    layersToRoom,
    moveLights,
    removeLights,
    reorderLights,
    reverseLights,
    squaresBetween,
  } from "#lib/shapes/drawing.js";
  import { STAGE } from "#lib/stage.js";
  import { notify } from "#lib/utils.js";

  /** Squared paper for drawing a model's lights on, one layer at a time. Needs a new
   * one for each model. */
  interface Props {
    drawing: Drawing;
    /** Lights that are selected, or that the next one follows */
    highlighted: number[];
    /** Returns whether it was changed, as the user may be asked first */
    /** Whether it changed: the user may be asked first */
    onChange: (drawing: Drawing) => boolean | Promise<boolean>;
  }
  let { drawing, highlighted = $bindable(), onChange }: Props = $props();

  const MAX_LIGHTS = 5000;
  /** Empty squares to leave around the lights */
  const MARGIN = 3;
  const MIN_COLUMNS = 24;
  const MIN_ROWS = 14;
  /** The size of a square, in pixels */
  const MIN_SQUARE = 14;
  const MAX_SQUARE = 30;

  const TOOLS = [
    { value: "draw", name: "Draw", icon: PhPencilSimpleDuotone },
    { value: "erase", name: "Erase", icon: PhEraserDuotone },
    { value: "select", name: "Select", icon: PhSelection },
  ] as const;

  type Stroke =
    | { type: "draw"; squares: Square[]; last: Square }
    | { type: "erase"; squares: Square[]; last: Square }
    | { type: "box"; from: Square; to: Square; add: boolean; run: boolean }
    | { type: "move"; from: Square; to: Square };

  let tool = $state<(typeof TOOLS)[number]["value"]>("draw");
  let chosenLayer: number | undefined = $state();
  let chosenAfter: number | undefined = $state();
  let chosen: ReadonlySet<number> = $state.raw(new Set());
  /** Where shift-clicking selects from */
  let anchor: number | undefined;
  // Only recorded once it's finished, so it's one step to undo
  let stroke: Stroke | undefined = $state.raw();
  let width = $state(0);
  let svg: SVGSVGElement | undefined = $state();

  const lights = $derived(drawing.lights.map((l, i) => ({ ...l, number: i + 1 })));
  const bounds = $derived(drawingBounds(drawing));
  const layers = $derived(bounds.max[2] - bounds.min[2] + 1);
  // One past either end, to start a new layer. Undoing can remove any of these.
  const layer = $derived(
    MathUtils.clamp(
      chosenLayer ?? drawing.lights[0]?.at[2] ?? 0,
      bounds.min[2] - 1,
      bounds.max[2] + 1,
    ),
  );
  const after = $derived(lights.find((l) => l.id === chosenAfter) ?? lights[lights.length - 1]);
  const selected = $derived(lights.filter((l) => chosen.has(l.id)));
  const selectedIds = $derived(new Set(selected.map((l) => l.id)));
  const elsewhere = $derived(selected.filter((l) => l.at[2] !== layer).length);

  const onLayer = $derived(lights.filter((l) => l.at[2] === layer));
  const inFront = $derived(lights.filter((l) => l.at[2] === layer - 1));
  const behind = $derived(lights.filter((l) => l.at[2] === layer + 1));
  /** Where the wire goes between two lights that are both on this layer */
  const wires = $derived(
    lights.slice(1).flatMap((to, i) => {
      const from = lights[i];
      return from.at[2] === layer && to.at[2] === layer ? [{ from, to }] : [];
    }),
  );

  $effect(() => {
    const shown = tool === "select" ? selected : tool === "draw" && after ? [after] : [];
    highlighted = shown.map((l) => l.number - 1);
  });

  // The paper only ever grows, so it doesn't jump around when lights are erased
  let largest: { left: number; right: number; bottom: number; top: number } | undefined;
  const paper = $derived.by(() => {
    const { min, max } = bounds;
    const spareColumns = Math.max(MARGIN, Math.ceil((MIN_COLUMNS - max[0] + min[0] - 1) / 2));
    const spareRows = Math.max(MARGIN, Math.ceil((MIN_ROWS - max[1] + min[1] - 1) / 2));
    const needed = largest
      ? {
          left: Math.min(largest.left, min[0] - MARGIN),
          right: Math.max(largest.right, max[0] + MARGIN),
          bottom: Math.min(largest.bottom, min[1] - MARGIN),
          top: Math.max(largest.top, max[1] + MARGIN),
        }
      : {
          left: min[0] - spareColumns,
          right: max[0] + spareColumns,
          bottom: min[1] - spareRows,
          top: max[1] + spareRows,
        };
    largest = needed;
    return {
      ...needed,
      columns: needed.right - needed.left + 1,
      rows: needed.top - needed.bottom + 1,
    };
  });
  const squareWidth = $derived(
    MathUtils.clamp(Math.floor(width / paper.columns), MIN_SQUARE, MAX_SQUARE),
  );
  // The same proportions as the real thing, unless that's too thin to use
  const squareHeight = $derived(
    squareWidth * MathUtils.clamp(drawing.gaps[1] / drawing.gaps[0], 0.7, 2),
  );
  const radius = $derived(Math.min(squareWidth, squareHeight) * 0.44);

  const x = (at: Square) => (at[0] - paper.left + 0.5) * squareWidth;
  const y = (at: Square) => (paper.top - at[1] + 0.5) * squareHeight;
  const same = (a: Square, b: Square) => a.every((v, i) => v === b[i]);
  const lightAt = (at: Square) => onLayer.find((l) => same(l.at, at));
  const color = (number: number) =>
    `color-mix(in srgb, ${STAGE.last} ${((number - 1) / Math.max(1, lights.length - 1)) * 100}%, ${STAGE.first})`;

  /** Find a light on the paper, from its place in the data order */
  export function show(index: number) {
    const light = lights.at(index);
    if (!light) return;
    chosenLayer = light.at[2];
    if (tool === "select") {
      chosen = new Set([light.id]);
      anchor = light.id;
    } else {
      tool = "draw";
      chosenAfter = light.id;
    }
    svg?.parentElement?.scrollTo({
      left: x(light.at) - svg.parentElement.clientWidth / 2,
      top: y(light.at) - svg.parentElement.clientHeight / 2,
    });
  }

  function squareAt(e: PointerEvent): Square {
    const rect = svg?.getBoundingClientRect();
    const column = Math.floor((e.clientX - (rect?.left ?? 0)) / squareWidth);
    const row = Math.floor((e.clientY - (rect?.top ?? 0)) / squareHeight);
    return [
      paper.left + MathUtils.clamp(column, 0, paper.columns - 1),
      paper.top - MathUtils.clamp(row, 0, paper.rows - 1),
      layer,
    ];
  }

  function onpointerdown(e: PointerEvent) {
    if (e.button !== 0 || !e.isPrimary) return;
    svg?.setPointerCapture(e.pointerId);
    const at = squareAt(e);
    const light = lightAt(at);
    if (tool === "draw") {
      // Carry on from a light by clicking it, or by dragging away from it
      if (light) chosenAfter = light.id;
      stroke = { type: "draw", squares: light ? [] : [at], last: at };
    } else if (tool === "erase") {
      stroke = { type: "erase", squares: [at], last: at };
    } else if (light && selectedIds.has(light.id) && !e.shiftKey) {
      stroke = { type: "move", from: at, to: at };
    } else {
      const add = e.shiftKey || e.ctrlKey || e.metaKey;
      stroke = { type: "box", from: at, to: at, add, run: e.shiftKey };
    }
  }

  function onpointermove(e: PointerEvent) {
    if (!stroke || !e.isPrimary) return;
    const at = squareAt(e);
    if (stroke.type === "box" || stroke.type === "move") {
      if (!same(at, stroke.to)) stroke = { ...stroke, to: at };
    } else if (!same(at, stroke.last)) {
      // The pointer can skip squares if it's moving quickly
      const squares = [...stroke.squares, ...squaresBetween(stroke.last, at)];
      stroke = { ...stroke, squares, last: at };
    }
  }

  function onpointerup(e: PointerEvent) {
    const finished = stroke;
    if (!finished || !e.isPrimary) return;
    stroke = undefined;
    if (finished.type === "draw") draw(finished.squares);
    else if (finished.type === "erase") {
      const erased = onLayer.filter((l) => finished.squares.some((s) => same(s, l.at)));
      remove(new Set(erased.map((l) => l.id)));
    } else if (same(finished.from, finished.to)) {
      click(finished.from, finished.type === "box" && finished.run);
    } else if (finished.type === "move") {
      move([finished.to[0] - finished.from[0], finished.to[1] - finished.from[1], 0]);
    } else {
      const inside = new Set(onLayer.filter((l) => isInside(l, finished)).map((l) => l.id));
      chosen = finished.add ? selectedIds.union(inside) : inside;
    }
  }

  function isInside({ at }: DrawnLight, { from, to }: { from: Square; to: Square }) {
    return [0, 1].every(
      (i) => at[i] >= Math.min(from[i], to[i]) && at[i] <= Math.max(from[i], to[i]),
    );
  }

  function click(at: Square, run: boolean) {
    const light = lightAt(at);
    if (!light) {
      if (!run) chosen = new Set();
      return;
    }
    const start = lights.find((l) => l.id === anchor);
    if (run && start) {
      const ends = [start.number, light.number].sort((a, b) => a - b);
      const between = lights.slice(ends[0] - 1, ends[1]).map((l) => l.id);
      chosen = selectedIds.union(new Set(between));
    } else {
      chosen = selectedIds.symmetricDifference(new Set([light.id]));
      anchor = light.id;
    }
  }

  async function draw(squares: Square[]) {
    const { drawing: next, added } = addLights(drawing, squares, after?.id);
    if (added.length === 0) return;
    if (next.lights.length > MAX_LIGHTS) {
      notify(`A drawing can have up to ${MAX_LIGHTS} lights`, "error");
      return;
    }
    if (await onChange(next)) chosenAfter = added.at(-1);
  }

  async function remove(ids: ReadonlySet<number>) {
    if (ids.size === 0) return;
    const next = removeLights(drawing, ids);
    if (next.lights.length === 0) {
      notify("A drawing needs at least one light", "error");
      return;
    }
    // Carry on from the one before, so a mistake can be drawn again
    const before = after && lights.slice(0, after.number).findLast((l) => !ids.has(l.id));
    if (await onChange(next)) chosenAfter = before?.id ?? next.lights[0].id;
  }

  function move(by: Square) {
    if (selected.length === 0) return;
    const next = moveLights(drawing, selectedIds, by);
    if (next) onChange(next);
    else notify("There are other lights in the way", "error");
  }

  async function changeLayer(direction: -1 | 1) {
    const by = layersToRoom(drawing, selectedIds, direction, false);
    const next = moveLights(drawing, selectedIds, [0, 0, by]);
    const from = elsewhere === selected.length ? selected[0].at[2] : layer;
    if (next && (await onChange(next))) chosenLayer = from + by;
  }

  async function copy(direction: -1 | 1) {
    if (lights.length + selected.length > MAX_LIGHTS) {
      notify(`A drawing can have up to ${MAX_LIGHTS} lights`, "error");
      return;
    }
    const by = layersToRoom(drawing, selectedIds, direction, true);
    const { drawing: next, added } = copyLights(drawing, selectedIds, [0, 0, by]);
    const from = elsewhere === selected.length ? selected[0].at[2] : layer;
    if (!(await onChange(next))) return;
    chosen = new Set(added);
    chosenLayer = from + by;
  }

  const ARROWS: Record<string, Square | undefined> = {
    ArrowLeft: [-1, 0, 0],
    ArrowRight: [1, 0, 0],
    ArrowUp: [0, 1, 0],
    ArrowDown: [0, -1, 0],
  };

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && stroke) {
      stroke = undefined;
    } else if (tool !== "select" || selected.length === 0 || e.ctrlKey || e.metaKey) {
      return;
    } else if (e.key === "Escape") {
      chosen = new Set();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      remove(selectedIds);
    } else {
      const by = ARROWS[e.key];
      if (!by) return;
      move(by);
    }
    // The page uses Escape to deselect the whole model
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<Panel title="Drawing">
  {#snippet headerRight()}
    <div class="flex flex-wrap items-center gap-2">
      <div class="join">
        {#each TOOLS as { value, name, icon: Icon } (value)}
          <button
            class="btn btn-xs join-item"
            class:btn-active={tool === value}
            aria-pressed={tool === value}
            onclick={() => (tool = value)}>
            <Icon />
            {name}
          </button>
        {/each}
      </div>
      <div class="flex items-center">
        <button
          class="btn btn-xs btn-square"
          aria-label="Layer in front"
          title="Layer in front"
          disabled={layer < bounds.min[2]}
          onclick={() => (chosenLayer = layer - 1)}>
          <PhCaretLeftDuotone />
        </button>
        <span class="min-w-32 px-2 text-center text-xs/6">
          {#if layer < bounds.min[2]}
            New layer in front
          {:else if layer > bounds.max[2]}
            New layer behind
          {:else}
            Layer {layer - bounds.min[2] + 1} of {layers}
          {/if}
        </span>
        <button
          class="btn btn-xs btn-square"
          aria-label="Layer behind"
          title="Layer behind"
          disabled={layer > bounds.max[2]}
          onclick={() => (chosenLayer = layer + 1)}>
          <PhCaretRightDuotone />
        </button>
      </div>
    </div>
  {/snippet}

  <div class="mb-2 flex min-h-8 flex-wrap items-center gap-2 text-sm">
    {#if tool === "draw"}
      {#if after && after.number < lights.length}
        <span>The next light goes between {after.number} and {after.number + 1}.</span>
        <button class="btn btn-xs" onclick={() => (chosenAfter = undefined)}>
          Go to the end
        </button>
      {:else}
        <span>The next light is number {lights.length + 1}.</span>
      {/if}
    {:else if tool === "erase"}
      <span>The lights after any you erase are renumbered.</span>
    {:else}
      <button
        class="btn btn-xs"
        disabled={onLayer.length === 0}
        onclick={() => (chosen = new Set(onLayer.map((l) => l.id)))}>
        Select layer
      </button>
      {#if selected.length > 0}
        <span>
          {selected.length} selected{elsewhere > 0 ? `, ${elsewhere} on other layers` : ""}
        </span>
        <button
          class="btn btn-xs"
          title="Reverse their data order"
          disabled={selected.length < 2}
          onclick={() => onChange(reverseLights(drawing, selectedIds))}>
          <PhArrowsLeftRight />
          Reverse
        </button>
        <button
          class="btn btn-xs"
          title="Copy to the next layer in front with room"
          onclick={() => copy(-1)}>
          <PhCopyDuotone />
          Copy in front
        </button>
        <button
          class="btn btn-xs"
          title="Copy to the next layer behind with room"
          onclick={() => copy(1)}>
          <PhCopyDuotone />
          Copy behind
        </button>
        <button
          class="btn btn-xs"
          title="Move to the next layer in front with room"
          onclick={() => changeLayer(-1)}>
          <PhArrowLineDownDuotone />
          Forwards
        </button>
        <button
          class="btn btn-xs"
          title="Move to the next layer behind with room"
          onclick={() => changeLayer(1)}>
          <PhArrowLineUpDuotone />
          Back
        </button>
        <button class="btn btn-xs" onclick={() => remove(selectedIds)}>
          <PhXBold />
          Remove
        </button>
        <div class="w-48" title="Change where they are in the data order. 0 is the start.">
          <NumberField
            label="Goes after light"
            value={selected[0].number - 1}
            min={0}
            max={lights.length}
            onChange={(n) => onChange(reorderLights(drawing, selectedIds, n))} />
        </div>
      {/if}
    {/if}
  </div>

  <div class="max-h-[60vh] overflow-auto rounded-lg bg-neutral-900" bind:clientWidth={width}>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <svg
      bind:this={svg}
      role="application"
      aria-label="Squared paper"
      tabindex="0"
      class={[
        "mx-auto block text-white outline-none select-none",
        tool === "select" ? "cursor-default" : "cursor-crosshair",
      ]}
      style:touch-action="pinch-zoom"
      width={paper.columns * squareWidth}
      height={paper.rows * squareHeight}
      {onpointerdown}
      {onpointermove}
      {onpointerup}
      onpointercancel={() => (stroke = undefined)}
      {onkeydown}>
      <defs>
        <pattern
          id="squares"
          width={squareWidth}
          height={squareHeight}
          patternUnits="userSpaceOnUse">
          <path
            d={`M ${squareWidth} 0 H 0 V ${squareHeight}`}
            fill="none"
            stroke="currentColor"
            stroke-opacity="0.15" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#squares)" />

      <!-- The layers either side, to line things up with -->
      {#each behind as light (light.id)}
        <circle
          cx={x(light.at)}
          cy={y(light.at)}
          r={radius * 0.5}
          fill="currentColor"
          opacity="0.25" />
      {/each}
      {#each inFront as light (light.id)}
        <circle
          cx={x(light.at)}
          cy={y(light.at)}
          r={radius}
          fill="none"
          stroke="currentColor"
          opacity="0.35" />
      {/each}

      {#each wires as { from, to } (to.id)}
        <line
          x1={x(from.at)}
          y1={y(from.at)}
          x2={x(to.at)}
          y2={y(to.at)}
          stroke={color(to.number)}
          stroke-opacity="0.6"
          stroke-width="2" />
      {/each}

      {#each onLayer as light (light.id)}
        {@const erasing =
          stroke?.type === "erase" && stroke.squares.some((s) => same(s, light.at))}
        {@const ringed =
          tool === "select"
            ? selectedIds.has(light.id) || (stroke?.type === "box" && isInside(light, stroke))
            : tool === "draw" && light.id === after?.id}
        <g opacity={erasing ? 0.2 : 1} data-light={light.number}>
          <circle
            cx={x(light.at)}
            cy={y(light.at)}
            r={radius}
            fill={color(light.number)}
            stroke={ringed ? "currentColor" : "none"}
            stroke-width="3" />
          <text
            x={x(light.at)}
            y={y(light.at)}
            text-anchor="middle"
            dominant-baseline="central"
            font-size={radius * (light.number < 100 ? 1.1 : light.number < 1000 ? 0.9 : 0.7)}
            fill={STAGE.ink}>
            {light.number}
          </text>
        </g>
      {/each}

      {#if stroke?.type === "draw"}
        {#each stroke.squares as square, i (i)}
          <circle cx={x(square)} cy={y(square)} r={radius} fill="currentColor" opacity="0.7" />
        {/each}
      {:else if stroke?.type === "box"}
        {@const { from, to } = stroke}
        <rect
          x={Math.min(x(from), x(to)) - squareWidth / 2}
          y={Math.min(y(from), y(to)) - squareHeight / 2}
          width={Math.abs(x(from) - x(to)) + squareWidth}
          height={Math.abs(y(from) - y(to)) + squareHeight}
          fill="currentColor"
          fill-opacity="0.1"
          stroke="currentColor"
          stroke-dasharray="4" />
      {:else if stroke?.type === "move"}
        {@const { from, to } = stroke}
        <g transform={`translate(${x(to) - x(from)} ${y(to) - y(from)})`}>
          {#each selected.filter((l) => l.at[2] === layer) as light (light.id)}
            <circle
              cx={x(light.at)}
              cy={y(light.at)}
              r={radius}
              fill="currentColor"
              opacity="0.6" />
          {/each}
        </g>
      {/if}
    </svg>
  </div>
  <p class="mt-2 text-xs opacity-60">
    {#if tool === "draw"}
      Click a square to add a light, or drag to add a run of them. Click a light to carry on
      from there instead.
    {:else if tool === "erase"}
      Click a light to remove it, or drag over several.
    {:else}
      Click lights or drag a box around them, then drag them or use the arrow keys to move.
      Shift-click selects everything between two lights in data order.
    {/if}
    Dots are on the layer behind, and rings are on the layer in front.
  </p>
</Panel>
