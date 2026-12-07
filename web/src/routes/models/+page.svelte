<script lang="ts">
  import type { Model } from "#lib/client/index.js";

  import { onMount } from "svelte";

  import { listModels } from "#lib/client/index.js";
  import ModelGroupEditor from "#lib/components/ModelGroupEditor.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import { notify } from "#lib/utils.js";

  let models: Model[] = [];

  onMount(async () => {
    await loadModels();
  });

  const loadModels = async () => {
    const { data, error } = await listModels();
    if (data) {
      models = data;
    } else {
      models = [];
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };
</script>

<svelte:head>
  <title>LEDPlayr: Models</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">View Models</h1>

  <Panel title="Models">
    {#if models.length > 0}
      <table class="table">
        <thead class="hidden sm:table-header-group">
          <tr>
            <th>Name</th>
            <th>Start Channel</th>
            <th>End Channel</th>
            <th>Node Count</th>
            <th>Channels per Node</th>
            <th>Channel Count</th>
            <th>String Count</th>
            <th>Strands per String</th>
          </tr>
        </thead>
        <tbody class="grid grid-cols-1 gap-2 sm:table-row-group">
          {#each models as row (row.Name)}
            <tr
              class="hover:bg-base-300 card mb-4 flex flex-col border sm:table-row sm:border-none">
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Name:</span>
                {row.Name}
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Start Channel:</span>
                {row.StartChannel}
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">End Channel:</span>
                {row.StartChannel + row.ChannelCount - 1}
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Node Count:</span>
                {row.ChannelCount / row.ChannelCountPerNode}
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Channels per Node:</span>
                {row.ChannelCountPerNode}
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Channel Count:</span>
                {row.ChannelCount}
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">String Node:</span>
                {row.StringCount}
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Strands per String:</span>
                {row.StrandsPerString}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </Panel>

  <Panel title="Model Groups">
    <p class="mb-3 text-sm text-gray-500">
      Group models together so the sequence editor can project one effect across all of them at
      once.
    </p>
    <ModelGroupEditor {models} />
  </Panel>
</div>
