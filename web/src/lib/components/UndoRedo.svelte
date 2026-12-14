<script lang="ts">
  import PhArrowClockwise from "~icons/ph/arrow-clockwise";
  import PhArrowCounterClockwise from "~icons/ph/arrow-counter-clockwise";

  interface Props {
    canUndo: boolean;
    canRedo: boolean;
    onUndo: () => void;
    onRedo: () => void;
    /** The buttons' size */
    size?: "btn-xs" | "btn-sm";
  }
  const { canUndo, canRedo, onUndo, onRedo, size = "btn-sm" }: Props = $props();
</script>

<button class="btn {size}" disabled={!canUndo} onclick={onUndo} title="Ctrl+Z">
  <PhArrowCounterClockwise />
  Undo
</button>
<button class="btn {size}" disabled={!canRedo} onclick={onRedo} title="Ctrl+Shift+Z">
  <PhArrowClockwise />
  Redo
</button>
