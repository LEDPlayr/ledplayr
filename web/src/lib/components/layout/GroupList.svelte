<!-- Every group, to choose one to edit -->
<script lang="ts">
  import type { Group } from "#lib/client/index.js";

  let {
    groups,
    groupId,
    onChoose,
  }: {
    groups: Group[];
    /** The group being edited */
    groupId: string | undefined;
    onChoose: (id: string | undefined) => void;
  } = $props();
</script>

<p class="mb-2 text-sm opacity-70">
  The sequence editor can run one effect across all the models in a group.
</p>
{#if groups.length > 0}
  <ul class="menu menu-sm w-full gap-1 p-0">
    {#each groups as g (g.id)}
      <li>
        <button
          class="flex"
          class:menu-active={g.id === groupId}
          aria-pressed={g.id === groupId}
          onclick={() => onChoose(g.id === groupId ? undefined : g.id)}>
          <span class="grow">{g.name}</span>
          <span class="text-xs opacity-60">
            {g.members.length === 1 ? "1 member" : `${g.members.length} members`}
          </span>
        </button>
      </li>
    {/each}
  </ul>
{/if}
