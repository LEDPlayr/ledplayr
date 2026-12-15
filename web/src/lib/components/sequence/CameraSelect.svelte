<!-- Chooses the camera view a preview is seen from -->
<script lang="ts">
  import type { Scene } from "#lib/client/index.js";

  let {
    scenes,
    value = $bindable(""),
    class: className = "",
  }: { scenes: Scene[]; value?: string; class?: string } = $props();
</script>

<label class={["select select-sm", className]}>
  <span class="label">Camera</span>
  <select bind:value>
    <option value="">Default view</option>
    {#each scenes as s (s.name)}
      <option value={s.name}>{s.name}</option>
    {/each}
  </select>
</label>
