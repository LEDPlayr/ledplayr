<!--
  What a list shows when there's nothing in it yet (docs/internals/StyleGuide.md):
  "No playlists yet.", then how to make one, if there's a button for it.
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  const { children }: { children: Snippet } = $props();
</script>

<p class="text-base-content/70 italic">{@render children()}</p>
