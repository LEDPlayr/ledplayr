<script lang="ts">
  import PhArrowClockwise from "~icons/ph/arrow-clockwise";
  import PhArrowCounterClockwise from "~icons/ph/arrow-counter-clockwise";

  interface Props {
    canUndo: boolean;
    canRedo: boolean;
    onUndo: () => void;
    onRedo: () => void;
  }
  const { canUndo, canRedo, onUndo, onRedo }: Props = $props();
</script>

<button class="btn btn-sm" disabled={!canUndo} onclick={onUndo} title="Ctrl+Z">
  <PhArrowCounterClockwise />
  Undo
</button>
<button class="btn btn-sm" disabled={!canRedo} onclick={onRedo} title="Ctrl+Shift+Z">
  <PhArrowClockwise />
  Redo
</button>
