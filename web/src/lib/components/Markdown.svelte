<!-- Draws blocks from `#lib/markdown.ts`. Links within the repository go to `base`. -->
<script lang="ts">
  import type { Block, Inline } from "#lib/markdown.js";

  import { resolveLink } from "#lib/markdown.js";

  interface Props {
    blocks: Block[];
    base: string;
  }

  let { blocks, base }: Props = $props();

  const headingClass: Record<number, string> = {
    1: "text-3xl font-bold",
    2: "text-2xl font-bold",
    3: "text-lg font-semibold mt-2",
  };
</script>

{#snippet inlines(items: Inline[])}
  {#each items as item, i (i)}
    {#if item.kind === "text"}
      {item.text}
    {:else if item.kind === "strong"}
      <strong>{@render inlines(item.children)}</strong>
    {:else if item.kind === "emphasis"}
      <em>{@render inlines(item.children)}</em>
    {:else if item.kind === "code"}
      <code class="bg-base-300 rounded-sm px-1 font-mono text-[0.9em]">{item.text}</code>
    {:else if item.href.startsWith("#")}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
      <a class="link link-primary" href={item.href}>{@render inlines(item.children)}</a>
    {:else}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
      <a
        class="link link-primary"
        rel="external"
        target="_blank"
        href={resolveLink(item.href, base)}>
        {@render inlines(item.children)}
      </a>
    {/if}
  {/each}
{/snippet}

{#snippet render(items: Block[])}
  {#each items as block, i (i)}
    {#if block.kind === "heading"}
      <svelte:element
        this={`h${Math.min(block.level + 1, 6)}`}
        id={block.id}
        class={headingClass[block.level] ?? "font-semibold"}>
        {@render inlines(block.children)}
      </svelte:element>
    {:else if block.kind === "paragraph"}
      <p>{@render inlines(block.children)}</p>
    {:else if block.kind === "code"}
      <pre class="bg-base-300 overflow-x-auto rounded-lg p-3 text-sm"><code
          >{block.text}</code></pre>
    {:else if block.kind === "quote"}
      <blockquote class="border-base-300 border-l-4 pl-4 opacity-80">
        {@render render(block.children)}
      </blockquote>
    {:else if block.kind === "rule"}
      <hr class="border-base-300" />
    {:else}
      <svelte:element
        this={block.ordered ? "ol" : "ul"}
        class={["flex flex-col gap-1 pl-6", block.ordered ? "list-decimal" : "list-disc"]}>
        {#each block.items as item, j (j)}
          <li class="pl-1 [&>*+*]:mt-2">{@render render(item)}</li>
        {/each}
      </svelte:element>
    {/if}
  {/each}
{/snippet}

<div class="flex flex-col gap-3 leading-relaxed">
  {@render render(blocks)}
</div>
