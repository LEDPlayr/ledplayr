<script lang="ts">
  import PhArrowArcLeftDuotone from "~icons/ph/arrow-arc-left-duotone";
  import PhArrowArcRightDuotone from "~icons/ph/arrow-arc-right-duotone";

  interface Props {
    canUndo: boolean;
    canRedo: boolean;
    onUndo: () => void;
    onRedo: () => void;
  }
  const { canUndo, canRedo, onUndo, onRedo }: Props = $props();
</script>

<button class="btn btn-sm" disabled={!canUndo} onclick={onUndo} title="Ctrl+Z">
  <PhArrowArcLeftDuotone />
  Undo
</button>
<button class="btn btn-sm" disabled={!canRedo} onclick={onRedo} title="Ctrl+Shift+Z">
  <PhArrowArcRightDuotone />
  Redo
</button>
