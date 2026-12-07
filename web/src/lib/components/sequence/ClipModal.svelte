<script lang="ts">
  import type { Scene } from "#lib/client/index.js";
  import type { LayoutIndex } from "#lib/layout.js";
  import type { Clip, ClipEffect, Layer } from "#lib/sequenceProject.js";

  import PhTrashDuotone from "~icons/ph/trash-duotone";

  import ClipForm from "#lib/components/sequence/ClipForm.svelte";
  import { resolveTarget } from "#lib/sequenceCompositor.js";

  export interface ClipModalTarget {
    layerId: string;
    /** `undefined` = add mode; present = edit mode. */
    clip: Clip | undefined;
  }

  interface Props {
    target: ClipModalTarget | undefined;
    /** The resolved layer for `target`, if it already exists - needed to
     * read/write `projection_mode` for a group-targeted layer. */
    layer: Layer | undefined;
    index: LayoutIndex;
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
  const { target, layer, index, scenes, currentFrame, onSave, onDelete, onClose }: Props =
    $props();

  const targetExists = $derived(
    layer !== undefined && resolveTarget(index, layer.target).length > 0,
  );

  let dialogEl: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (target && targetExists) {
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

    {#if target && targetExists}
      {#key target.clip?.id ?? "add"}
        <ClipForm {scenes} initial={target.clip} {currentFrame} {onSave} />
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
