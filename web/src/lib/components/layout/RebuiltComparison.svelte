<!-- How far a model's rebuilt lights are from where they were, to keep them or go back -->
<script lang="ts">
  import type { Model } from "#lib/client/index.js";

  import { distancesBetween } from "#lib/layout.js";

  let {
    before,
    after,
    onKeep,
    onGoBack,
  }: {
    /** The model as it was */
    before: Model;
    /** The model rebuilt as a shape */
    after: Model;
    onKeep: () => void;
    onGoBack: () => void;
  } = $props();

  const cm = $derived(distancesBetween(before, after).map((d) => d * 100));
  const average = $derived(cm.reduce((a, b) => a + b, 0) / cm.length);
  const furthest = $derived(Math.max(...cm));
</script>

<div role="alert" class="alert alert-soft mb-4 flex flex-col items-start gap-2 text-sm">
  <p>
    The old lights are shown in pink. The new ones are {average.toFixed(1)}cm away on average,
    and {furthest.toFixed(1)}cm at most.
  </p>
  {#if before.nodes.length !== after.nodes.length}
    <p class="text-warning">It had {before.nodes.length} lights before.</p>
  {/if}
  <div class="flex gap-2">
    <button class="btn btn-primary btn-sm" onclick={onKeep}>Keep the new ones</button>
    <button class="btn btn-sm" onclick={onGoBack}>Go back</button>
  </div>
</div>
