<script lang="ts">
  import type { GroupMember, Model, ModelGroup, Submodel } from "#lib/client/index.js";

  import PhArrowDown from "~icons/ph/arrow-down";
  import PhArrowUp from "~icons/ph/arrow-up";
  import PhNotePencilDuotone from "~icons/ph/note-pencil-duotone";
  import PhPlusDuotone from "~icons/ph/plus-duotone";

  import { onMount } from "svelte";

  import {
    delModelGroup,
    listModelGroups,
    listSubmodels,
    saveModelGroup,
  } from "#lib/client/index.js";
  import Delete from "#lib/components/Delete.svelte";
  import { notify } from "#lib/utils.js";

  interface Props {
    models: Model[];
    /** Called after any create/edit/delete, so a caller with its own group
     * dropdown (e.g. the sequence editor) can refresh its list. */
    onGroupsChanged?: () => void;
  }
  const { models, onGroupsChanged }: Props = $props();

  let groups: ModelGroup[] = $state([]);
  let submodels: Submodel[] = $state([]);

  onMount(async () => {
    await Promise.all([loadGroups(), loadSubmodels()]);
  });

  async function loadGroups() {
    const { data, error } = await listModelGroups();
    groups = data ?? [];
    if (error) {
      notify(`${error.error}`, "error");
    }
  }

  async function loadSubmodels() {
    const { data, error } = await listSubmodels();
    submodels = data ?? [];
    if (error) {
      notify(`${error.error}`, "error");
    }
  }

  async function notifyChanged() {
    await loadGroups();
    onGroupsChanged?.();
  }

  function memberLabel(member: GroupMember): string {
    return member.kind === "model" ? member.name : `${member.model} / ${member.submodel}`;
  }

  function memberKey(member: GroupMember): string {
    return member.kind === "model"
      ? `model:${member.name}`
      : `submodel:${member.model}/${member.submodel}`;
  }

  function membersEqual(a: GroupMember, b: GroupMember): boolean {
    return memberKey(a) === memberKey(b);
  }

  // --- shared create/edit form: `editingName` is undefined while
  // creating a new group, or the original name of the group being
  // edited. Both cases share one member-list editing surface instead of
  // "new group draft" and "existing group" each keeping their own. ---
  let formOpen = $state(false);
  let editingName: string | undefined = $state(undefined);
  let draftName = $state("");
  let draftMembers: GroupMember[] = $state([]);
  let addKind: "model" | "submodel" = $state("model");
  let addModelName = $state("");
  let addSubmodelModel = $state("");
  let addSubmodelName = $state("");

  const submodelsForAddModel = $derived(submodels.filter((s) => s.model === addSubmodelModel));

  function memberChips(group: ModelGroup, max = 2): { shown: GroupMember[]; extra: number } {
    return {
      shown: group.members.slice(0, max),
      extra: Math.max(0, group.members.length - max),
    };
  }

  function pendingMember(): GroupMember | undefined {
    if (addKind === "model") {
      return addModelName ? { kind: "model", name: addModelName } : undefined;
    }
    return addSubmodelModel && addSubmodelName
      ? { kind: "submodel", model: addSubmodelModel, submodel: addSubmodelName }
      : undefined;
  }

  function resetAddFields() {
    addModelName = "";
    addSubmodelModel = "";
    addSubmodelName = "";
  }

  function addToDraft() {
    const member = pendingMember();
    if (!member || draftMembers.some((m) => membersEqual(m, member))) return;
    draftMembers = [...draftMembers, member];
    resetAddFields();
  }

  function removeFromDraft(member: GroupMember) {
    draftMembers = draftMembers.filter((m) => !membersEqual(m, member));
  }

  function moveDraftMember(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= draftMembers.length) return;
    const copy = [...draftMembers];
    [copy[index], copy[target]] = [copy[target], copy[index]];
    draftMembers = copy;
  }

  function startNew() {
    formOpen = true;
    editingName = undefined;
    draftName = "";
    draftMembers = [];
    addKind = "model";
    resetAddFields();
  }

  function startEdit(group: ModelGroup) {
    formOpen = true;
    editingName = group.name;
    draftName = group.name;
    draftMembers = [...group.members];
    addKind = "model";
    resetAddFields();
  }

  function cancelForm() {
    formOpen = false;
    editingName = undefined;
    draftName = "";
    draftMembers = [];
  }

  async function saveForm() {
    const name = editingName ?? draftName.trim();
    if (!name || draftMembers.length === 0) return;

    const { error } = await saveModelGroup({
      path: { name },
      body: { name, members: draftMembers },
    });

    if (error) {
      notify(`${error.error}`, "error");
    } else {
      cancelForm();
      await notifyChanged();
    }
  }

  async function deleteGroup(name: string) {
    const { error } = await delModelGroup({ path: { name } });
    if (error) {
      notify(`${error.error}`, "error");
    } else {
      if (editingName === name) cancelForm();
      await notifyChanged();
    }
  }
</script>

<div class="flex flex-col gap-3">
  <div class="flex items-center justify-between">
    <h3 class="text-lg">Groups</h3>
    <button class="btn btn-primary btn-sm" onclick={startNew}>
      <PhPlusDuotone />
      New Group
    </button>
  </div>

  {#if groups.length > 0}
    <div class="overflow-x-auto">
      <table class="table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Members</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {#each groups as group (group.name)}
            {@const chips = memberChips(group)}
            <tr class={editingName === group.name && formOpen ? "bg-primary/10" : ""}>
              <td class="font-semibold">{group.name}</td>
              <td>
                <div class="flex flex-wrap items-center gap-1">
                  {#each chips.shown as member (memberKey(member))}
                    <span
                      class="badge badge-sm {member.kind === 'model'
                        ? 'badge-info'
                        : 'badge-secondary'}">
                      {memberLabel(member)}
                    </span>
                  {/each}
                  {#if chips.extra > 0}
                    <span class="badge badge-sm badge-ghost">+{chips.extra}</span>
                  {/if}
                </div>
              </td>
              <td>
                <div class="flex justify-end gap-1">
                  <button
                    class="btn btn-ghost btn-xs"
                    aria-label={`Edit ${group.name}`}
                    onclick={() => startEdit(group)}>
                    <PhNotePencilDuotone />
                  </button>
                  <Delete
                    showText={false}
                    class="btn-xs"
                    aria-label={`Delete ${group.name}`}
                    callback={() => deleteGroup(group.name)} />
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <p class="text-gray-500">No model groups yet.</p>
  {/if}

  {#if formOpen}
    <div class="border-primary bg-primary/5 flex flex-col gap-3 rounded-lg border p-3">
      <div class="flex items-center justify-between">
        <span class="font-semibold">
          {editingName ? `Editing "${editingName}"` : "New Group"}
        </span>
        <button class="btn btn-ghost btn-xs" onclick={cancelForm}>Cancel</button>
      </div>

      {#if !editingName}
        <label class="input input-sm w-full max-w-xl">
          <span class="label">Name</span>
          <input type="text" bind:value={draftName} placeholder="Christmas Trees" />
        </label>
      {/if}

      <div class="join w-full max-w-xl">
        <label class="select select-sm join-item">
          <span class="label">Kind</span>
          <select bind:value={addKind}>
            <option value="model">Whole model</option>
            <option value="submodel">Submodel</option>
          </select>
        </label>

        {#if addKind === "model"}
          <label class="select select-sm join-item grow">
            <span class="label">Model</span>
            <select bind:value={addModelName}>
              <option value="">Choose a model</option>
              {#each models as model (model.Name)}
                <option value={model.Name}>{model.Name}</option>
              {/each}
            </select>
          </label>
        {:else}
          <label class="select select-sm join-item">
            <span class="label">Model</span>
            <select
              bind:value={addSubmodelModel}
              onchange={() => {
                addSubmodelName = "";
              }}>
              <option value="">Choose a model</option>
              {#each models as model (model.Name)}
                <option value={model.Name}>{model.Name}</option>
              {/each}
            </select>
          </label>
          <label class="select select-sm join-item grow">
            <span class="label">Submodel</span>
            <select bind:value={addSubmodelName} disabled={!addSubmodelModel}>
              <option value="">Choose a submodel</option>
              {#each submodelsForAddModel as s (s.name)}
                <option value={s.name}>{s.name}</option>
              {/each}
            </select>
          </label>
        {/if}

        <button class="btn btn-sm join-item" onclick={addToDraft} disabled={!pendingMember()}>
          <PhPlusDuotone />
          Add
        </button>
      </div>

      {#if draftMembers.length > 0}
        <ul class="menu bg-base-100 w-full max-w-xl rounded-sm">
          {#each draftMembers as member, index (memberKey(member))}
            <li>
              <div class="flex items-center justify-between gap-2">
                <span>{index + 1}. {memberLabel(member)}</span>
                <div class="flex items-center gap-1">
                  <button
                    class="btn btn-ghost btn-xs"
                    aria-label="Move up"
                    disabled={index === 0}
                    onclick={() => moveDraftMember(index, -1)}>
                    <PhArrowUp />
                  </button>
                  <button
                    class="btn btn-ghost btn-xs"
                    aria-label="Move down"
                    disabled={index === draftMembers.length - 1}
                    onclick={() => moveDraftMember(index, 1)}>
                    <PhArrowDown />
                  </button>
                  <button
                    class="btn btn-ghost btn-xs"
                    aria-label="Remove from group"
                    onclick={() => removeFromDraft(member)}>
                    &times;
                  </button>
                </div>
              </div>
            </li>
          {/each}
        </ul>
      {/if}

      <button
        class="btn btn-primary btn-sm w-fit"
        disabled={(!editingName && !draftName.trim()) || draftMembers.length === 0}
        onclick={saveForm}>
        {editingName ? "Save Changes" : "Create Group"}
      </button>
    </div>
  {/if}
</div>
