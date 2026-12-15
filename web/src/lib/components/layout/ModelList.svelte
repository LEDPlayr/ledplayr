<!-- Every model, to choose one, or to add to and take out of a group -->
<script lang="ts">
  import type { Group, Layout } from "#lib/client/index.js";

  import PhCheckSquareDuotone from "~icons/ph/check-square-duotone";
  import PhSquareDuotone from "~icons/ph/square-duotone";

  import Empty from "#lib/components/Empty.svelte";

  let {
    layout,
    selectedId = $bindable(),
    group,
    members,
    onToggle,
  }: {
    layout: Layout;
    selectedId: string | undefined;
    /** The group being edited, which clicking a model adds it to or takes it out of */
    group: Group | undefined;
    /** Each model's lights in the group */
    members: Record<string, "all" | number[]>;
    onToggle: (modelId: string) => void;
  } = $props();

  const wiredIds = $derived(
    layout.controllers.flatMap((c) =>
      c.wiring.flatMap((w) => ("model_id" in w ? [w.model_id] : [])),
    ),
  );
</script>

{#if layout.models.length > 0}
  <ul class="menu menu-sm w-full gap-1 p-0">
    {#each layout.models as model (model.id)}
      {@const member = members[model.id]}
      <li>
        <button
          class="flex"
          class:menu-active={model.id === selectedId}
          aria-pressed={group ? member === "all" : model.id === selectedId}
          onclick={() => {
            if (group) onToggle(model.id);
            else selectedId = model.id === selectedId ? undefined : model.id;
          }}>
          {#if group}
            {#if member === "all"}
              <PhCheckSquareDuotone class="text-info" aria-hidden="true" />
            {:else}
              <PhSquareDuotone class="opacity-40" aria-hidden="true" />
            {/if}
          {/if}
          <span class="grow">{model.name}</span>
          {#if !wiredIds.includes(model.id)}
            <span class="badge badge-warning badge-xs">Not wired</span>
          {/if}
          <span class="text-xs opacity-60">{model.nodes.length}</span>
        </button>
      </li>
    {/each}
  </ul>
{:else}
  <Empty>
    No models yet. Add a shape to make one. If you used an earlier version of LEDPlayr, your
    data needs converting first: see "Moving from xLights" in the README.
  </Empty>
{/if}
