<script lang="ts">
  import type { Layout, Model } from "#lib/client/index.js";

  import PhTrashDuotone from "~icons/ph/trash-duotone";

  import { getProject, listProjects } from "#lib/client/index.js";
  import { normalizeProject } from "#lib/sequenceProject.js";

  /** A delete button that first shows what uses the model. */
  interface Props {
    layout: Layout;
    model: Model;
    onDelete: () => void;
  }
  const { layout, model, onDelete }: Props = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let projects: string[] | undefined = $state();

  const controllers = $derived(
    layout.controllers.filter((c) =>
      c.wiring.some((w) => "model_id" in w && w.model_id === model.id),
    ),
  );
  const groups = $derived(
    layout.groups.filter((g) => g.members.some((m) => m.model_id === model.id)),
  );

  async function open() {
    projects = undefined;
    dialog?.showModal();

    const { data: all = [] } = await listProjects();
    const using = await Promise.all(
      all.map(async ({ name }) => {
        const { data } = await getProject({ path: { name } });
        const layers = data ? (normalizeProject(data).layers ?? []) : [];
        const used = layers.some(
          ({ target }) =>
            (target.type === "model" || target.type === "submodel") &&
            target.model_id === model.id,
        );
        return used ? [name] : [];
      }),
    );
    projects = using.flat();
  }
</script>

<button class="btn btn-sm btn-error btn-outline" onclick={open}>
  <PhTrashDuotone />
  Delete
</button>

<dialog bind:this={dialog} class="modal">
  <div class="modal-box">
    <h3 class="text-lg font-bold">Delete {model.name}?</h3>

    <ul class="my-4 flex list-disc flex-col gap-2 pl-5">
      {#each controllers as c (c.id)}
        <li>
          It's wired to <b>{c.name}</b>. Anything after it will move up, so if the lights are
          still connected, add skipped lights in its place.
        </li>
      {/each}
      {#if groups.length > 0}
        <li>It will be removed from these groups: {groups.map((g) => g.name).join(", ")}.</li>
      {/if}
      {#if projects === undefined}
        <li class="opacity-60">Checking your projects...</li>
      {:else if projects.length > 0}
        <li>
          These projects have layers for it, which will stop working: {projects.join(", ")}.
        </li>
      {/if}
      {#if controllers.length === 0 && groups.length === 0 && projects?.length === 0}
        <li>Nothing uses it.</li>
      {/if}
      <li>Nothing is final until you save the layout.</li>
    </ul>

    <div class="modal-action">
      <button class="btn btn-sm" onclick={() => dialog?.close()}>Cancel</button>
      <button
        class="btn btn-sm btn-error"
        onclick={() => {
          dialog?.close();
          onDelete();
        }}>
        Delete
      </button>
    </div>
  </div>
</dialog>
