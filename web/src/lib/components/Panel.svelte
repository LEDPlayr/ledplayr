<script lang="ts">
  import type { Snippet } from "svelte";

  import PhCaretDown from "~icons/ph/caret-down";

  interface Props {
    title: string;
    collapsible?: boolean;
    open?: boolean;
    headerRight?: Snippet;
    children: Snippet;
  }

  let {
    title,
    collapsible = false,
    open = $bindable(false),
    headerRight,
    children,
  }: Props = $props();
</script>

{#snippet head()}
  <h2
    class="text-base-content/60 flex items-center gap-2 text-xs font-bold tracking-wide uppercase">
    {#if collapsible}
      <PhCaretDown class="group-open:rotate-180" />
    {/if}
    {title}
  </h2>
  {#if headerRight}
    {@render headerRight()}
  {/if}
{/snippet}

<div class="border-base-300 bg-base-100 rounded-xl border">
  {#if collapsible}
    <details class="group" bind:open>
      <summary
        class="border-base-300 flex cursor-pointer list-none items-center justify-between gap-2 border-b px-4 py-3 marker:content-none">
        {@render head()}
      </summary>
      <div class="p-4">
        {@render children()}
      </div>
    </details>
  {:else}
    <div class="border-base-300 flex items-center justify-between gap-2 border-b px-4 py-3">
      {@render head()}
    </div>
    <div class="p-4">
      {@render children()}
    </div>
  {/if}
</div>
