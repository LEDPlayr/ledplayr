<script lang="ts">
  import type { Model, ModelGroup, Scene, Submodel } from "#lib/client/index.js";
  import type { Clip, ClipEffect, Layer } from "#lib/sequenceProject.js";

  import PhTrashDuotone from "~icons/ph/trash-duotone";

  import ClipForm from "#lib/components/sequence/ClipForm.svelte";

  export interface ClipModalTarget {
    layerId: string;
    /** `undefined` = add mode; present = edit mode. */
    clip: Clip | undefined;
  }

  interface Props {
    target: ClipModalTarget | undefined;
    /** The resolved layer for `target`, if it already exists - needed to
     * read/write `projection_mode` for a group-targeted layer, and to
     * derive the node count this clip is being edited against. */
    layer: Layer | undefined;
    models: Model[];
    groups: ModelGroup[];
    submodels: Submodel[];
    scenes: Scene[];
    currentFrame: number;
    onSave: (clipData: {
      start_frame: number;
      length_frames: number;
      speed: number;
      effect: ClipEffect;
    }) => void;
    onDelete: () => void;
    onClose: () => void;
  }
  const {
    target,
    layer,
    models,
    groups,
    submodels,
    scenes,
    currentFrame,
    onSave,
    onDelete,
    onClose,
  }: Props = $props();

  const model = $derived.by(() => {
    const target = layer?.target;
    return target?.type === "model" ? models.find((m) => m.Name === target.name) : undefined;
  });
  const group = $derived.by(() => {
    const target = layer?.target;
    return target?.type === "group" ? groups.find((g) => g.name === target.name) : undefined;
  });
  const submodel = $derived.by(() => {
    const target = layer?.target;
    return target?.type === "submodel"
      ? submodels.find((s) => s.model === target.model && s.name === target.submodel)
      : undefined;
  });

  // The node count to fetch/cache Pattern/MovingPattern gradients for. A
  // group has no single "own" count the way a model does; using the
  // combined member count matches "group" projection_mode's actual
  // semantics - "per_model" mode, where members can have different counts,
  // is a known imprecision here. A submodel has no arithmetic equivalent
  // (unlike a whole model's `ChannelCount/3`) - its count is just the size
  // of its own explicit node list, the same convention
  // `sequenceCompositor.ts` uses for submodel contributions.
  const formCount = $derived.by(() => {
    if (model) return model.ChannelCount / 3;
    if (submodel) return submodel.nodes.length;
    if (group) {
      return group.members.reduce((sum, member) => {
        if (member.kind === "model") {
          const m = models.find((x) => x.Name === member.name);
          return sum + (m ? m.ChannelCount / 3 : 0);
        }
        const s = submodels.find((x) => x.model === member.model && x.name === member.submodel);
        return sum + (s ? s.nodes.length : 0);
      }, 0);
    }
    return undefined;
  });

  let dialogEl: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (target && formCount !== undefined) {
      dialogEl?.showModal();
    } else {
      dialogEl?.close();
    }
  });
</script>

<dialog bind:this={dialogEl} class="modal" onclose={onClose}>
  <div class="modal-box">
    <h3 class="text-lg font-bold">
      {target?.clip ? "Edit Clip" : "Add Clip"}
    </h3>

    {#if layer?.target.type === "group"}
      <label class="select select-sm mb-2 w-fit">
        <span class="label">Projection</span>
        <select
          value={layer.target.projection_mode ?? "per_model"}
          onchange={(e) => {
            if (layer.target.type === "group") {
              layer.target.projection_mode = e.currentTarget.value as "per_model" | "group";
            }
          }}>
          <option value="per_model">Per-model (each member independently)</option>
          <option value="group">Group (cascade across the whole group)</option>
        </select>
      </label>
    {/if}

    {#if target && formCount !== undefined}
      {#key target.clip?.id ?? "add"}
        <ClipForm count={formCount} {scenes} initial={target.clip} {currentFrame} {onSave} />
      {/key}
    {/if}

    <div class="modal-action">
      {#if target?.clip}
        <button
          type="button"
          class="btn btn-error"
          onclick={() => {
            onDelete();
          }}>
          <PhTrashDuotone />
          Delete
        </button>
      {/if}
      <button
        type="button"
        class="btn"
        onclick={() => {
          dialogEl?.close();
        }}>
        Cancel
      </button>
    </div>
  </div>
</dialog>
