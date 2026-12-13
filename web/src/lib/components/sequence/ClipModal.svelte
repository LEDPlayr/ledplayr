<script lang="ts">
  import type { Scene } from "#lib/client/index.js";
  import type { LayoutIndex } from "#lib/layout.js";
  import type { Clip, ClipEffect, Layer } from "#lib/sequenceProject.js";

  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
  import PhTrashDuotone from "~icons/ph/trash-duotone";

  import ClipForm from "#lib/components/sequence/ClipForm.svelte";
  import { resolveTarget, targetNodeSets } from "#lib/sequenceCompositor.js";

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
    /** Of the project, to work out how long an imported clip is */
    stepTimeMs: number;
    /** Sequences baked from this project, which can't be imported into it */
    projectName: string;
    /** The project's lyrics tracks, for a face to sing */
    lyrics?: { id: string; name: string }[];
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
    index,
    scenes,
    currentFrame,
    stepTimeMs,
    projectName,
    lyrics = [],
    onSave,
    onDelete,
    onClose,
  }: Props = $props();

  const targetExists = $derived(
    layer !== undefined && resolveTarget(index, layer.target).length > 0,
  );

  let dialogEl: HTMLDialogElement | undefined = $state();
  let form: ReturnType<typeof ClipForm> | undefined = $state();
  let canSubmit = $state(false);

  $effect(() => {
    if (target && targetExists) {
      dialogEl?.showModal();
    } else {
      dialogEl?.close();
    }
  });
</script>

<dialog bind:this={dialogEl} class="modal" onclose={onClose}>
  <!-- Only the form scrolls, so the buttons can always be reached -->
  <div class="modal-box flex max-h-[90dvh] flex-col p-0">
    <h3 class="border-base-300 border-b px-6 py-4 text-lg font-bold">
      {target?.clip ? "Edit Clip" : "Add Clip"}
    </h3>

    <div class="min-h-0 grow overflow-y-auto px-6 py-4">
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
          <ClipForm
            bind:this={form}
            bind:canSubmit
            {scenes}
            initial={target.clip}
            {currentFrame}
            {stepTimeMs}
            {projectName}
            {lyrics}
            lights={layer
              ? targetNodeSets(index, layer.target).map((nodes) => nodes.length)
              : []}
            {onSave} />
        {/key}
      {/if}
    </div>

    <div class="border-base-300 flex items-center gap-2 border-t px-6 py-4">
      {#if target?.clip}
        <button class="btn btn-sm btn-error btn-outline" onclick={onDelete}>
          <PhTrashDuotone />
          Delete
        </button>
      {/if}
      <button class="btn btn-sm ml-auto" onclick={() => dialogEl?.close()}>Cancel</button>
      <button
        class="btn btn-sm btn-primary"
        disabled={!canSubmit}
        onclick={() => form?.submit()}>
        <PhFloppyDiskDuotone />
        {target?.clip ? "Save" : "Add"}
      </button>
    </div>
  </div>
</dialog>
