<script lang="ts">
  import type { Group, GroupMember, Layout } from "#lib/client/index.js";

  import PhArrowDown from "~icons/ph/arrow-down";
  import PhArrowUp from "~icons/ph/arrow-up";
  import PhNotePencilDuotone from "~icons/ph/note-pencil-duotone";
  import PhPlusDuotone from "~icons/ph/plus-duotone";

  import Delete from "#lib/components/Delete.svelte";
  import { memberName, updateLayout } from "#lib/layout.js";
  import { newId } from "#lib/utils.js";

  interface Props {
    layout: Layout;
    /** Called with the new layout after any create, edit or delete */
    onChange: (layout: Layout) => void;
  }
  const { layout, onChange }: Props = $props();

  function memberKey(member: GroupMember): string {
    return member.kind === "model"
      ? member.model_id
      : `${member.model_id}/${member.submodel_id}`;
  }

  function membersEqual(a: GroupMember, b: GroupMember): boolean {
    return memberKey(a) === memberKey(b);
  }

  // One form for both creating and editing. `editingId` is undefined while
  // creating a new group.
  let formOpen = $state(false);
  let editingId: string | undefined = $state(undefined);
  let draftName = $state("");
  let draftMembers: GroupMember[] = $state([]);
  let addKind: "model" | "submodel" = $state("model");
  let addModelId = $state("");
  let addSubmodelId = $state("");

  const addSubmodels = $derived(
    layout.models.find((m) => m.id === addModelId)?.submodels ?? [],
  );

  function memberChips(group: Group, max = 2): { shown: GroupMember[]; extra: number } {
    return {
      shown: group.members.slice(0, max),
      extra: Math.max(0, group.members.length - max),
    };
  }

  function pendingMember(): GroupMember | undefined {
    if (!addModelId) return undefined;
    if (addKind === "model") return { kind: "model", model_id: addModelId };
    if (!addSubmodelId) return undefined;
    return { kind: "submodel", model_id: addModelId, submodel_id: addSubmodelId };
  }

  function resetAddFields() {
    addModelId = "";
    addSubmodelId = "";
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

  function openForm(group?: Group) {
    formOpen = true;
    editingId = group?.id;
    draftName = group?.name ?? "";
    draftMembers = group ? [...group.members] : [];
    addKind = "model";
    resetAddFields();
  }

  function cancelForm() {
    formOpen = false;
    editingId = undefined;
    draftName = "";
    draftMembers = [];
  }

  async function saveForm() {
    const name = draftName.trim();
    if (!name || draftMembers.length === 0) return;

    const group = {
      id: editingId ?? newId(),
      name,
      members: $state.snapshot(draftMembers),
    };
    const saved = await updateLayout(layout, (draft) => {
      const existing = draft.groups.findIndex((g) => g.id === group.id);
      if (existing >= 0) draft.groups[existing] = group;
      else draft.groups.push(group);
    });
    if (saved) {
      cancelForm();
      onChange(saved);
    }
  }

  async function deleteGroup(id: string) {
    const saved = await updateLayout(layout, (draft) => {
      draft.groups = draft.groups.filter((g) => g.id !== id);
    });
    if (saved) {
      if (editingId === id) cancelForm();
      onChange(saved);
    }
  }
</script>

<div class="flex flex-col gap-3">
  <div class="flex items-center justify-between">
    <h3 class="text-lg">Groups</h3>
    <button class="btn btn-primary btn-sm" onclick={() => openForm()}>
      <PhPlusDuotone />
      New Group
    </button>
  </div>

  {#if layout.groups.length > 0}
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
          {#each layout.groups as group (group.id)}
            {@const chips = memberChips(group)}
            <tr class={editingId === group.id && formOpen ? "bg-primary/10" : ""}>
              <td class="font-semibold">{group.name}</td>
              <td>
                <div class="flex flex-wrap items-center gap-1">
                  {#each chips.shown as member (memberKey(member))}
                    <span
                      class="badge badge-sm {member.kind === 'model'
                        ? 'badge-info'
                        : 'badge-secondary'}">
                      {memberName(layout, member)}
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
                    onclick={() => openForm(group)}>
                    <PhNotePencilDuotone />
                  </button>
                  <Delete
                    showText={false}
                    class="btn-xs"
                    aria-label={`Delete ${group.name}`}
                    callback={() => deleteGroup(group.id)} />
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
          {editingId ? "Edit Group" : "New Group"}
        </span>
        <button class="btn btn-ghost btn-xs" onclick={cancelForm}>Cancel</button>
      </div>

      <label class="input input-sm w-full max-w-xl">
        <span class="label">Name</span>
        <input type="text" bind:value={draftName} placeholder="Christmas Trees" />
      </label>

      <div class="join w-full max-w-xl">
        <label class="select select-sm join-item">
          <span class="label">Kind</span>
          <select bind:value={addKind}>
            <option value="model">Whole model</option>
            <option value="submodel">Submodel</option>
          </select>
        </label>

        <label class="select select-sm join-item grow">
          <span class="label">Model</span>
          <select
            bind:value={addModelId}
            onchange={() => {
              addSubmodelId = "";
            }}>
            <option value="">Choose a model</option>
            {#each layout.models as model (model.id)}
              <option value={model.id}>{model.name}</option>
            {/each}
          </select>
        </label>

        {#if addKind === "submodel"}
          <label class="select select-sm join-item grow">
            <span class="label">Submodel</span>
            <select bind:value={addSubmodelId} disabled={!addModelId}>
              <option value="">Choose a submodel</option>
              {#each addSubmodels as s (s.id)}
                <option value={s.id}>{s.name}</option>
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
                <span>{index + 1}. {memberName(layout, member)}</span>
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
        disabled={!draftName.trim() || draftMembers.length === 0}
        onclick={saveForm}>
        {editingId ? "Save Changes" : "Create Group"}
      </button>
    </div>
  {/if}
</div>
