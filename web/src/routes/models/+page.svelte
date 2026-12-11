<script lang="ts">
  import type { Layout, Model } from "#lib/client/index.js";

  import { onMount } from "svelte";

  import ModelGroupEditor from "#lib/components/ModelGroupEditor.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import { loadLayout } from "#lib/layout.js";
  import { resolve } from "$app/paths";

  let layout: Layout | undefined = $state.raw();

  onMount(async () => {
    layout = await loadLayout();
  });

  /** Width, height and depth in metres, before the model is turned */
  function size(model: Model): string {
    if (model.nodes.length === 0) return "-";
    return [0, 1, 2]
      .map((axis) => {
        const values = model.nodes.map((n) => n[axis]);
        return (Math.max(...values) - Math.min(...values)).toFixed(2);
      })
      .join(" × ");
  }

  function wiredTo(layout: Layout, model: Model): string {
    const names = layout.controllers
      .filter((c) => c.wiring.some((w) => "model_id" in w && w.model_id === model.id))
      .map((c) => c.name);
    return names.join(", ") || "Not wired";
  }
</script>

<svelte:head>
  <title>LEDPlayr: Models</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">View Models</h1>

  {#if layout}
    <Panel title="Models">
      {#if layout.models.length > 0}
        <div class="overflow-x-auto">
          <table class="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Lights</th>
                <th>Strands</th>
                <th>Submodels</th>
                <th>Size (m)</th>
                <th>Controller</th>
              </tr>
            </thead>
            <tbody>
              {#each layout.models as model (model.id)}
                <tr class="hover:bg-base-300">
                  <td class="font-semibold">
                    <a class="link" href={resolve(`/layout?model=${model.id}`)}>{model.name}</a>
                  </td>
                  <td>{model.nodes.length}</td>
                  <td>{model.strands.length}</td>
                  <td>{model.submodels.length}</td>
                  <td>{size(model)}</td>
                  <td>{wiredTo(layout, model)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {:else}
        <p class="text-gray-500">
          No models yet. If you used an earlier version of LEDPlayr, your data needs converting
          first: see "Moving from xLights" in the README.
        </p>
      {/if}
    </Panel>

    <Panel title="Model Groups">
      <p class="mb-3 text-sm text-gray-500">
        Group models together so the sequence editor can project one effect across all of them
        at once.
      </p>
      <ModelGroupEditor
        {layout}
        onChange={(saved) => {
          layout = saved;
        }} />
    </Panel>
  {/if}
</div>
