<script lang="ts">
  import type { Snippet } from "svelte";

  import PhCaretDown from "~icons/ph/caret-down";

  interface Props {
    title: string;
    collapsible?: boolean;
    open?: boolean;
    headerRight?: Snippet;
    /** For the panel itself, such as to fill the space it's in */
    class?: string;
    /** For what's in it */
    bodyClass?: string;
    children: Snippet;
  }

  let {
    title,
    collapsible = false,
    open = $bindable(false),
    headerRight,
    class: cls = "",
    bodyClass = "p-4",
    children,
  }: Props = $props();
</script>

{#snippet head()}
  <h2
    class="text-base-content/60 flex shrink-0 items-center gap-2 text-xs font-bold tracking-wide uppercase">
    {#if collapsible}
      <PhCaretDown class="group-open:rotate-180" />
    {/if}
    {title}
  </h2>
  {#if headerRight}
    {@render headerRight()}
  {/if}
{/snippet}

<div class="border-base-300 bg-base-100 rounded-xl border {cls}">
  {#if collapsible}
    <details class="group" bind:open>
      <summary
        class="border-base-300 flex cursor-pointer list-none items-center justify-between gap-2 border-b px-4 py-3 marker:content-none">
        {@render head()}
      </summary>
      <div class={bodyClass}>
        {@render children()}
      </div>
    </details>
  {:else}
    <div class="border-base-300 flex items-center justify-between gap-2 border-b px-4 py-3">
      {@render head()}
    </div>
    <div class={bodyClass}>
      {@render children()}
    </div>
  {/if}
</div>
