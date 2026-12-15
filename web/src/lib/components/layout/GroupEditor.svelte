<script lang="ts">
  import type { Group, GroupMember, Layout } from "#lib/client/index.js";

  import PhArrowFatDownDuotone from "~icons/ph/arrow-fat-down-duotone";
  import PhArrowFatUpDuotone from "~icons/ph/arrow-fat-up-duotone";
  import PhDotsSixVertical from "~icons/ph/dots-six-vertical";
  import PhXBold from "~icons/ph/x-bold";

  import Delete from "#lib/components/Delete.svelte";
  import Empty from "#lib/components/Empty.svelte";
  import { memberName, submodelNodes } from "#lib/layout.js";

  /** Changes a group in a layout being edited. Nothing is saved here. */
  interface Props {
    layout: Layout;
    group: Group;
    onRename: (name: string) => void;
    onMembers: (members: GroupMember[]) => void;
    onDelete: () => void;
  }
  const { layout, group, onRename, onMembers, onDelete }: Props = $props();

  const key = (m: GroupMember) =>
    m.kind === "model" ? m.model_id : `${m.model_id}/${m.submodel_id}`;
  const taken = $derived(group.members.map(key));

  function lights(member: GroupMember): number {
    const model = layout.models.find((m) => m.id === member.model_id);
    if (!model) return 0;
    if (member.kind === "model") return model.nodes.length;
    const submodel = model.submodels.find((s) => s.id === member.submodel_id);
    return submodel ? submodelNodes(model, submodel).length : 0;
  }

  // Shown in the new order while dragging, and only changed when it's dropped, so a
  // whole drag is one step to undo
  let order: GroupMember[] | undefined = $state.raw();
  let dragging: number | undefined = $state();
  const members = $derived(order ?? group.members);

  const moved = (list: GroupMember[], from: number, to: number) =>
    list.toSpliced(from, 1).toSpliced(to, 0, list[from]);

  function add(value: string) {
    const [modelId, submodelId] = value.split("/");
    if (!modelId || taken.includes(value)) return;
    const member: GroupMember = submodelId
      ? { kind: "submodel", model_id: modelId, submodel_id: submodelId }
      : { kind: "model", model_id: modelId };
    onMembers([...group.members, member]);
  }
</script>

<div class="flex flex-col gap-3">
  <label class="input input-sm w-full">
    <span class="label">Name</span>
    <input
      type="text"
      value={group.name}
      onchange={(e) => {
        onRename(e.currentTarget.value);
        e.currentTarget.value = group.name;
      }} />
  </label>

  <p class="text-sm opacity-70">
    Click models in the view or the list to add or take them out. Effects cascade through them
    in this order.
  </p>

  {#if members.length > 0}
    <ol class="flex flex-col gap-1" aria-label="Members">
      {#each members as member, i (key(member))}
        <!-- Arrows do the same as dragging, for touch screens and keyboards -->
        <li
          class="border-base-300 flex cursor-grab items-center gap-1 rounded-sm border py-0.5 pr-1 pl-2 text-sm"
          class:opacity-50={dragging === i}
          draggable="true"
          ondragstart={() => {
            dragging = i;
            order = group.members;
          }}
          ondragover={(e) => {
            if (dragging === undefined || !order) return;
            e.preventDefault();
            if (dragging !== i) {
              order = moved(order, dragging, i);
              dragging = i;
            }
          }}
          ondrop={(e) => e.preventDefault()}
          ondragend={() => {
            if (order && order !== group.members) onMembers(order);
            order = undefined;
            dragging = undefined;
          }}>
          <PhDotsSixVertical class="shrink-0 opacity-50" aria-hidden="true" />
          <span class="grow">
            {i + 1}. {memberName(layout, member)}
            <span class="opacity-60">({lights(member)})</span>
          </span>
          <button
            class="btn btn-ghost btn-xs btn-square"
            aria-label="Move up"
            disabled={i === 0}
            onclick={() => onMembers(moved(group.members, i, i - 1))}>
            <PhArrowFatUpDuotone />
          </button>
          <button
            class="btn btn-ghost btn-xs btn-square"
            aria-label="Move down"
            disabled={i === members.length - 1}
            onclick={() => onMembers(moved(group.members, i, i + 1))}>
            <PhArrowFatDownDuotone />
          </button>
          <button
            class="btn btn-ghost btn-xs btn-square"
            aria-label={`Take ${memberName(layout, member)} out`}
            onclick={() => onMembers(group.members.filter((m) => key(m) !== key(member)))}>
            <PhXBold />
          </button>
        </li>
      {/each}
    </ol>
  {:else}
    <Empty>Nothing in it yet. Choose models in the Models list to put them in.</Empty>
  {/if}

  <label class="select select-sm w-full">
    <span class="label">Add</span>
    <select
      aria-label="Add to the group"
      value=""
      onchange={(e) => {
        add(e.currentTarget.value);
        e.currentTarget.value = "";
      }}>
      <option value="" disabled>A model or submodel</option>
      {#each layout.models as model (model.id)}
        <optgroup label={model.name}>
          <option value={model.id} disabled={taken.includes(model.id)}>
            All of {model.name}
          </option>
          {#each model.submodels as submodel (submodel.id)}
            {@const value = `${model.id}/${submodel.id}`}
            <option {value} disabled={taken.includes(value)}>{submodel.name}</option>
          {/each}
        </optgroup>
      {/each}
    </select>
  </label>

  <!-- Nothing's final until the layout is saved, so it doesn't ask -->
  <Delete confirm={false} text="Delete group" ondelete={onDelete} />
</div>
