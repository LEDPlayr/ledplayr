<script lang="ts">
  import type { Controller, Layout, WiringEntry } from "#lib/client/index.js";

  import PhArrowFatDownDuotone from "~icons/ph/arrow-fat-down-duotone";
  import PhArrowFatUpDuotone from "~icons/ph/arrow-fat-up-duotone";
  import PhDotsSixVertical from "~icons/ph/dots-six-vertical";
  import PhPencilSimpleDuotone from "~icons/ph/pencil-simple-duotone";
  import PhPlusCircleDuotone from "~icons/ph/plus-circle-duotone";
  import PhXBold from "~icons/ph/x-bold";

  import { onMount } from "svelte";

  import { loadLayout } from "#lib/api.js";
  import { guardLeaving } from "#lib/ask.svelte.js";
  import Empty from "#lib/components/Empty.svelte";
  import FormDialog from "#lib/components/FormDialog.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import { updateLayout } from "#lib/layout.js";
  import { newId, notify } from "#lib/utils.js";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";

  let layout: Layout | undefined = $state.raw();
  let draft: Controller | undefined = $state();
  let dialogOpen = $state(false);
  // Closing the dialog, however it's closed, drops what was in it
  $effect(() => {
    if (!dialogOpen) draft = undefined;
  });
  let modelToAdd = $state("");
  let lightsToSkip = $state(1);

  onMount(async () => {
    layout = await loadLayout();

    // Links from the Layout page can choose a controller
    const linked = page.url.searchParams.get("controller");
    const controller = layout?.controllers.find((c) => c.id === linked);
    if (controller) edit(controller);
  });

  const unsaved = $derived.by(() => {
    if (!draft) return false;
    const saved = layout?.controllers.find((c) => c.id === draft?.id);
    return JSON.stringify(draft) !== JSON.stringify(saved);
  });

  guardLeaving(() => unsaved, "Leave without saving your changes to this controller?");

  const isNew = $derived(!layout?.controllers.some((c) => c.id === draft?.id));

  /** How many controllers each model is on, including changes not saved yet */
  const timesWired = $derived.by(() => {
    const others = layout?.controllers.filter((c) => c.id !== draft?.id) ?? [];
    const counts: Record<string, number> = {};
    for (const entry of [...others, ...(draft ? [draft] : [])].flatMap((c) => c.wiring)) {
      // Parts of a split model are meant to be in more than one place
      if ("model_id" in entry && !entry.range) {
        counts[entry.model_id] = (counts[entry.model_id] ?? 0) + 1;
      }
    }
    return counts;
  });

  const unwired = $derived.by(() => {
    const wired = new Set(
      layout?.controllers.flatMap((c) =>
        c.wiring.flatMap((w) => ("model_id" in w ? [w.model_id] : [])),
      ),
    );
    return layout?.models.filter((m) => !wired.has(m.id)) ?? [];
  });

  function model(id: string) {
    return layout?.models.find((m) => m.id === id);
  }

  function entryLights(entry: WiringEntry): number {
    if ("skip" in entry) return entry.skip;
    return entry.range?.count ?? model(entry.model_id)?.nodes.length ?? 0;
  }

  function entryName(entry: WiringEntry): string {
    if ("skip" in entry) return "Skipped";
    const name = model(entry.model_id)?.name ?? "(deleted)";
    if (!entry.range) return name;
    const { start, count } = entry.range;
    return `${name}, lights ${start + 1} to ${start + count}`;
  }

  function totalLights(controller: Controller): number {
    return controller.wiring.reduce((sum, w) => sum + entryLights(w), 0);
  }

  function edit(controller?: Controller) {
    draft = controller
      ? structuredClone(controller)
      : { id: newId(), name: "", address: "", enabled: true, wiring: [] };
    modelToAdd = "";
    dialogOpen = true;
  }

  const ADDRESS = /^\d{1,3}(\.\d{1,3}){3}$/;
  const addressOk = $derived(!draft?.address || ADDRESS.test(draft.address.trim()));
  const nameTaken = $derived(
    !!draft &&
      !!layout?.controllers.some((c) => c.id !== draft?.id && c.name === draft?.name.trim()),
  );
  const canSave = $derived(
    !!draft?.name.trim() && !!draft.address.trim() && addressOk && !nameTaken,
  );

  function addModel() {
    if (!draft || !modelToAdd) return;
    draft.wiring.push({ model_id: modelToAdd });
    modelToAdd = "";
  }

  function addSkip() {
    if (!draft || !(lightsToSkip >= 1)) return;
    draft.wiring.push({ skip: Math.floor(lightsToSkip), channels_per_node: 3 });
  }

  function move(from: number, to: number) {
    if (!draft) return;
    const [entry] = draft.wiring.splice(from, 1);
    draft.wiring.splice(to, 0, entry);
  }

  /** Position of the wiring entry being dragged */
  let dragging: number | undefined = $state();

  async function save(): Promise<boolean> {
    if (!layout || !draft) return false;
    const controller = {
      ...$state.snapshot(draft),
      name: draft.name.trim(),
      address: draft.address.trim(),
    };
    const saved = await updateLayout(layout, (l) => {
      const existing = l.controllers.findIndex((c) => c.id === controller.id);
      if (existing >= 0) l.controllers[existing] = controller;
      else l.controllers.push(controller);
    });
    if (!saved) return false;
    layout = saved;
    notify("Saved. Restart the player to use the change.", "success");
    return true;
  }

  async function remove() {
    if (!layout || !draft) return;
    const id = draft.id;
    const saved = await updateLayout(layout, (l) => {
      l.controllers = l.controllers.filter((c) => c.id !== id);
    });
    if (saved) layout = saved;
  }
</script>

<svelte:head>
  <title>LEDPlayr: Controllers</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Controllers</h1>

  {#if layout}
    <Panel title="Controllers">
      {#snippet headerRight()}
        <button class="btn btn-primary btn-sm" onclick={() => edit()}>
          <PhPlusCircleDuotone />
          New controller
        </button>
      {/snippet}
      <div class="flex flex-col gap-3">
        {#if unwired.length > 0}
          <div role="alert" class="alert alert-warning alert-soft">
            <span>Not wired to a controller: {unwired.map((m) => m.name).join(", ")}</span>
          </div>
        {/if}

        {#if layout.controllers.length > 0}
          <table class="table">
            <thead class="hidden sm:table-header-group">
              <tr>
                <th>Name</th>
                <th>Address</th>
                <th>On</th>
                <th>Wiring</th>
                <th>Lights</th>
                <th></th>
              </tr>
            </thead>
            <tbody class="grid grid-cols-1 gap-2 sm:table-row-group">
              {#each layout.controllers as c (c.id)}
                <tr
                  class="hover:bg-base-300 card mb-4 flex flex-col border sm:table-row sm:border-none"
                  data-testid="controller-row">
                  <td class="flex flex-row font-semibold sm:table-cell">
                    <span class="grow sm:hidden">Name:</span>
                    {c.name}
                  </td>
                  <td class="flex flex-row tabular-nums sm:table-cell">
                    <span class="grow font-semibold sm:hidden">Address:</span>
                    {c.address}
                  </td>
                  <td class="flex flex-row sm:table-cell">
                    <span class="grow font-semibold sm:hidden">On:</span>
                    {c.enabled ? "Yes" : "No"}
                  </td>
                  <td class="flex flex-row gap-4 sm:table-cell">
                    <span class="grow font-semibold sm:hidden">Wiring:</span>
                    <span class="text-right sm:text-left">
                      {c.wiring.map(entryName).join(" → ") || "Nothing"}
                    </span>
                  </td>
                  <td class="flex flex-row tabular-nums sm:table-cell">
                    <span class="grow font-semibold sm:hidden">Lights:</span>
                    {totalLights(c)}
                  </td>
                  <td class="sm:table-cell sm:w-16">
                    <button
                      class="btn btn-sm w-full sm:w-auto"
                      aria-label={`Edit ${c.name}`}
                      onclick={() => edit(c)}>
                      <PhPencilSimpleDuotone /> <span class="sm:hidden">Edit</span>
                    </button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {:else}
          <Empty>No controllers yet. Press New controller to make one.</Empty>
        {/if}
      </div>
    </Panel>

    <FormDialog
      bind:open={dialogOpen}
      wide
      title={isNew
        ? "New Controller"
        : `Edit ${layout.controllers.find((c) => c.id === draft?.id)?.name ?? ""}`}
      {canSave}
      onSave={save}
      onDelete={isNew ? undefined : remove}>
      {#if draft}
        <div class="flex flex-col gap-3">
          <label class="input w-full">
            <span class="label">Name</span>
            <input type="text" bind:value={draft.name} placeholder="Front door" required />
          </label>
          {#if nameTaken}
            <p class="text-error text-sm">
              There's already a controller called {draft.name.trim()}.
            </p>
          {/if}

          <label class="input w-full">
            <span class="label">IP Address</span>
            <input type="text" bind:value={draft.address} placeholder="192.168.1.10" required />
          </label>
          {#if !addressOk}
            <p class="text-error text-sm">The address should look like 192.168.1.10.</p>
          {/if}

          <label class="label">
            Enabled
            <input type="checkbox" bind:checked={draft.enabled} class="toggle" />
          </label>

          <h3 class="text-lg">Wiring</h3>
          <p class="text-base-content/70 text-sm">
            List what's connected, in order, starting from the controller.
          </p>

          {#if draft.wiring.length > 0}
            <ol class="flex flex-col gap-1">
              {#each draft.wiring as entry, i (entry)}
                <!-- The entry moves as it's dragged over the others. The arrows do the
                     same job for touch screens and keyboards. -->
                <li
                  class="border-base-300 flex cursor-grab items-center gap-2 rounded-sm border px-3 py-1"
                  class:opacity-50={dragging === i}
                  draggable="true"
                  ondragstart={() => {
                    dragging = i;
                  }}
                  ondragover={(e) => {
                    if (dragging === undefined) return;
                    e.preventDefault();
                    if (dragging !== i) {
                      move(dragging, i);
                      dragging = i;
                    }
                  }}
                  ondrop={(e) => e.preventDefault()}
                  ondragend={() => {
                    dragging = undefined;
                  }}>
                  <PhDotsSixVertical class="opacity-50" aria-hidden="true" />
                  <span class="grow">
                    {i + 1}.
                    {#if "model_id" in entry}
                      <a class="link" href={resolve(`/layout?model=${entry.model_id}`)}>
                        {entryName(entry)}
                      </a>
                    {:else}
                      {entryName(entry)}
                    {/if}
                    <span class="opacity-60">({entryLights(entry)} lights)</span>
                    {#if "model_id" in entry && timesWired[entry.model_id] > 1}
                      <span class="badge badge-warning badge-sm">Wired more than once</span>
                    {/if}
                  </span>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs btn-square"
                    aria-label="Move up"
                    disabled={i === 0}
                    onclick={() => move(i, i - 1)}>
                    <PhArrowFatUpDuotone />
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs btn-square"
                    aria-label="Move down"
                    disabled={i === draft.wiring.length - 1}
                    onclick={() => move(i, i + 1)}>
                    <PhArrowFatDownDuotone />
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs btn-square"
                    aria-label="Remove"
                    onclick={() => draft?.wiring.splice(i, 1)}>
                    <PhXBold />
                  </button>
                </li>
              {/each}
            </ol>
          {/if}

          <div class="join">
            <label class="select select-sm join-item grow">
              <span class="label">Model</span>
              <select bind:value={modelToAdd}>
                <option value="">Choose a model</option>
                {#each layout.models as m (m.id)}
                  <option value={m.id}>{m.name}</option>
                {/each}
              </select>
            </label>
            <button
              type="button"
              class="btn btn-sm join-item"
              disabled={!modelToAdd}
              onclick={addModel}>
              <PhPlusCircleDuotone />
              Add
            </button>
          </div>

          <div class="join">
            <label class="input input-sm join-item grow">
              <span class="label">Lights to skip</span>
              <input type="number" min="1" step="1" bind:value={lightsToSkip} />
            </label>
            <button type="button" class="btn btn-sm join-item" onclick={addSkip}>
              <PhPlusCircleDuotone />
              Add
            </button>
          </div>
        </div>
      {/if}
    </FormDialog>
  {/if}
</div>
