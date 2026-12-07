<script lang="ts">
  import type { Controller, Layout, WiringEntry } from "#lib/client/index.js";

  import PhArrowDown from "~icons/ph/arrow-down";
  import PhArrowUp from "~icons/ph/arrow-up";
  import PhDotsSixVertical from "~icons/ph/dots-six-vertical";
  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
  import PhNotePencilDuotone from "~icons/ph/note-pencil-duotone";
  import PhPlusDuotone from "~icons/ph/plus-duotone";

  import { onMount } from "svelte";

  import Delete from "#lib/components/Delete.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import { loadLayout, updateLayout } from "#lib/layout.js";
  import { newId, notify } from "#lib/utils.js";
  import { beforeNavigate } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";

  let layout: Layout | undefined = $state.raw();
  let draft: Controller | undefined = $state();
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

  beforeNavigate((navigation) => {
    if (!unsaved) return;
    // The browser asks for itself when leaving the app completely
    if (
      navigation.willUnload ||
      !confirm("Leave without saving your changes to this controller?")
    ) {
      navigation.cancel();
    }
  });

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
  }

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

  async function save() {
    if (!layout || !draft) return;

    const controller = { ...$state.snapshot(draft), name: draft.name.trim() };
    if (!controller.name) {
      notify("The controller needs a name", "error");
      return;
    }
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(controller.address)) {
      notify("The address should look like 192.168.1.10", "error");
      return;
    }

    const saved = await updateLayout(layout, (l) => {
      const existing = l.controllers.findIndex((c) => c.id === controller.id);
      if (existing >= 0) l.controllers[existing] = controller;
      else l.controllers.push(controller);
    });
    if (saved) {
      layout = saved;
      draft = undefined;
      notify("Saved. Restart the player to use the change.", "success");
    }
  }

  async function remove(id: string) {
    if (!layout) return;
    const saved = await updateLayout(layout, (l) => {
      l.controllers = l.controllers.filter((c) => c.id !== id);
    });
    if (saved) {
      layout = saved;
      if (draft?.id === id) draft = undefined;
    }
  }
</script>

<svelte:head>
  <title>LEDPlayr: Controllers</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Manage Controllers</h1>

  {#if layout}
    <Panel title="Controllers">
      <div class="flex flex-col gap-3">
        <button class="btn btn-primary btn-sm w-fit" onclick={() => edit()}>
          <PhPlusDuotone />
          New Controller
        </button>

        {#if unwired.length > 0}
          <div role="alert" class="alert alert-warning">
            <span>Not wired to a controller: {unwired.map((m) => m.name).join(", ")}</span>
          </div>
        {/if}

        {#if layout.controllers.length > 0}
          <div class="overflow-x-auto">
            <table class="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>IP Address</th>
                  <th>Enabled</th>
                  <th>Wiring</th>
                  <th>Lights</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {#each layout.controllers as c (c.id)}
                  <tr class={draft?.id === c.id ? "bg-primary/10" : "hover:bg-base-300"}>
                    <td class="font-semibold">{c.name}</td>
                    <td>{c.address}</td>
                    <td>{c.enabled ? "Yes" : "No"}</td>
                    <td>{c.wiring.map(entryName).join(" → ") || "Nothing"}</td>
                    <td>{totalLights(c)}</td>
                    <td>
                      <div class="flex justify-end gap-1">
                        <button
                          class="btn btn-ghost btn-xs"
                          aria-label={`Edit ${c.name}`}
                          onclick={() => edit(c)}>
                          <PhNotePencilDuotone />
                        </button>
                        <Delete
                          showText={false}
                          class="btn-xs"
                          aria-label={`Delete ${c.name}`}
                          callback={() => remove(c.id)} />
                      </div>
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {:else}
          <p class="text-gray-500">No controllers yet.</p>
        {/if}
      </div>
    </Panel>

    {#if draft}
      <Panel title={isNew ? "New Controller" : "Edit Controller"}>
        <div class="flex max-w-xl flex-col gap-3">
          <label class="input w-full">
            <span class="label">Name</span>
            <input type="text" bind:value={draft.name} placeholder="Front door" />
          </label>

          <label class="input w-full">
            <span class="label">IP Address</span>
            <input type="text" bind:value={draft.address} placeholder="192.168.1.10" />
          </label>

          <label class="label">
            Enabled
            <input type="checkbox" bind:checked={draft.enabled} class="toggle" />
          </label>

          <h3 class="text-lg">Wiring</h3>
          <p class="text-sm text-gray-500">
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
                    class="btn btn-ghost btn-xs"
                    aria-label="Move up"
                    disabled={i === 0}
                    onclick={() => move(i, i - 1)}>
                    <PhArrowUp />
                  </button>
                  <button
                    class="btn btn-ghost btn-xs"
                    aria-label="Move down"
                    disabled={i === draft.wiring.length - 1}
                    onclick={() => move(i, i + 1)}>
                    <PhArrowDown />
                  </button>
                  <button
                    class="btn btn-ghost btn-xs"
                    aria-label="Remove"
                    onclick={() => draft?.wiring.splice(i, 1)}>
                    &times;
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
            <button class="btn btn-sm join-item" disabled={!modelToAdd} onclick={addModel}>
              <PhPlusDuotone />
              Add
            </button>
          </div>

          <div class="join">
            <label class="input input-sm join-item grow">
              <span class="label">Lights to skip</span>
              <input type="number" min="1" step="1" bind:value={lightsToSkip} />
            </label>
            <button class="btn btn-sm join-item" onclick={addSkip}>
              <PhPlusDuotone />
              Add
            </button>
          </div>

          <div class="flex gap-2">
            <button class="btn btn-primary btn-sm" onclick={save}>
              <PhFloppyDiskDuotone />
              Save
            </button>
            <button
              class="btn btn-ghost btn-sm"
              onclick={() => {
                draft = undefined;
              }}>
              Cancel
            </button>
          </div>
        </div>
      </Panel>
    {/if}
  {/if}
</div>
