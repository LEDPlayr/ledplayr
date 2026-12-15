<script lang="ts">
  import type { EditorDocument } from "#lib/editorDocument.svelte.js";
  import type { EditorSelection } from "#lib/editorSelection.svelte.js";
  import type { Tool } from "#lib/timelinePointer.svelte.js";

  import PhAlignLeftSimpleDuotone from "~icons/ph/align-left-simple-duotone";
  import PhAlignRightSimpleDuotone from "~icons/ph/align-right-simple-duotone";
  import PhArrowArcLeftDuotone from "~icons/ph/arrow-arc-left-duotone";
  import PhArrowArcRightDuotone from "~icons/ph/arrow-arc-right-duotone";
  import PhClipboardTextDuotone from "~icons/ph/clipboard-text-duotone";
  import PhCopyDuotone from "~icons/ph/copy-duotone";
  import PhCursorDuotone from "~icons/ph/cursor-duotone";
  import PhHandDuotone from "~icons/ph/hand-duotone";
  import PhMagnetDuotone from "~icons/ph/magnet-duotone";
  import PhMagnifyingGlassDuotone from "~icons/ph/magnifying-glass-duotone";
  import PhPencilSimpleDuotone from "~icons/ph/pencil-simple-duotone";
  import PhStackPlusDuotone from "~icons/ph/stack-plus-duotone";
  import PhTimerDuotone from "~icons/ph/timer-duotone";
  import PhTrashDuotone from "~icons/ph/trash-duotone";

  import ToolButton from "#lib/components/ToolButton.svelte";
  import * as prefs from "#lib/prefs.svelte.js";

  /** The sequence editor's timeline bar: changing what's on the timeline, and how it's shown */
  interface Props {
    doc: EditorDocument;
    selection: EditorSelection;
    /** Opens the one thing selected, to edit it */
    onOpen: () => void;
    tool: Tool;
    pxPerFrame: number;
  }
  let {
    doc,
    selection,
    onOpen,
    tool = $bindable(),
    pxPerFrame = $bindable(),
  }: Props = $props();
</script>

<!-- The timeline bar: changing what's on it, and how it's shown. Icons, each named
     when pointed at, so it fits on one line and the lanes don't jump as the selection
     changes. Above the lanes, so its tooltips are. -->
<div
  class="relative z-50 flex min-w-0 grow items-center justify-end gap-1 max-lg:flex-wrap"
  role="toolbar"
  aria-label="Timeline">
  {#if selection.ids.length > 0}
    <span class="text-base-content/60 mr-1 truncate text-xs">
      {selection.text} selected
    </span>
    {#if selection.ids.length === 1}
      <div class="join">
        <ToolButton
          icon={PhPencilSimpleDuotone}
          label="Edit"
          keys="Enter, or double-click"
          onclick={onOpen} />
      </div>
    {/if}
    <div class="join">
      <ToolButton
        icon={PhAlignLeftSimpleDuotone}
        label="Start here"
        keys="["
        hint="Starts the selected clips at the playhead"
        onclick={() => selection.align("start")} />
      <ToolButton
        icon={PhAlignRightSimpleDuotone}
        label="End here"
        keys="]"
        hint="Ends the selected clips at the playhead"
        onclick={() => selection.align("end")} />
    </div>
    <div class="join">
      <ToolButton
        icon={PhStackPlusDuotone}
        label="Duplicate"
        keys="Ctrl+D"
        onclick={selection.duplicate} />
      <ToolButton
        icon={PhTrashDuotone}
        label="Delete"
        keys="Delete"
        onclick={selection.delete} />
    </div>
  {/if}
  <div class="join">
    {#if selection.ids.length > 0}
      <ToolButton icon={PhCopyDuotone} label="Copy" keys="Ctrl+C" onclick={selection.copy} />
    {/if}
    <ToolButton
      icon={PhClipboardTextDuotone}
      label="Paste"
      keys="Ctrl+V"
      hint="At the playhead, on the layer picked"
      disabled={!selection.clipBoard}
      onclick={selection.paste} />
  </div>
  <div class="join ml-2">
    <ToolButton
      icon={PhArrowArcLeftDuotone}
      label="Undo"
      keys="Ctrl+Z"
      disabled={!doc.history?.canUndo}
      onclick={doc.undo} />
    <ToolButton
      icon={PhArrowArcRightDuotone}
      label="Redo"
      keys="Ctrl+Shift+Z"
      disabled={!doc.history?.canRedo}
      onclick={doc.redo} />
  </div>
  <div class="join ml-2" role="group" aria-label="Tool">
    <ToolButton
      icon={PhCursorDuotone}
      label="Select"
      keys="V"
      hint="Drag on an empty part of the lanes to select the clips in a box"
      pressed={tool === "select"}
      onclick={() => (tool = "select")} />
    <ToolButton
      icon={PhHandDuotone}
      label="Pan"
      keys="H"
      hint="Drag to move about the timeline. The middle button does too, with either."
      pressed={tool === "pan"}
      onclick={() => (tool = "pan")} />
  </div>
  <div class="join ml-2">
    <ToolButton
      icon={PhMagnetDuotone}
      label="Snap"
      hint="Clips snap to the ruler's marks"
      pressed={prefs.snap.value}
      onclick={() => (prefs.snap.value = !prefs.snap.value)} />
    <ToolButton
      icon={PhTimerDuotone}
      label="Seconds"
      hint="Count the ruler, and snap clips, in seconds rather than frames"
      pressed={prefs.rulerUnits.value === "seconds"}
      onclick={() =>
        (prefs.rulerUnits.value =
          prefs.rulerUnits.value === "seconds" ? "frames" : "seconds")} />
  </div>
  <div class="tooltip tooltip-bottom ml-2 flex items-center gap-1" data-tip="Zoom">
    <PhMagnifyingGlassDuotone class="size-[18px] opacity-70" aria-hidden="true" />
    <input
      type="range"
      min="1"
      max="20"
      bind:value={pxPerFrame}
      aria-label="Zoom"
      class="range range-xs w-24" />
  </div>
</div>
