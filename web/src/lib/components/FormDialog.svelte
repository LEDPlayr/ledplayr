<!--
  @component
  Creating or editing one thing, in a dialog: the title, the form, which scrolls when it's
  long, and Delete, Cancel and Save, which can always be reached. Every page that keeps a
  list of things uses it, as the sequence editor's clips do.
-->
<script lang="ts">
  import type { Component, Snippet } from "svelte";

  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";

  import Delete from "#lib/components/Delete.svelte";

  interface Props {
    open: boolean;
    title: string;
    /** Whether the form's filled in enough to save */
    canSave?: boolean;
    saveLabel?: string;
    /** The save button's icon, when it isn't saving, such as uploading */
    saveIcon?: Component;
    /** Returns whether it saved, so the dialog only closes if it did */
    onSave: () => Promise<boolean> | boolean;
    /** Only when editing something that's already there */
    onDelete?: () => Promise<void>;
    /** For forms with tables, such as a playlist's sequences */
    wide?: boolean;
    children: Snippet;
  }

  let {
    open = $bindable(),
    title,
    canSave = true,
    saveLabel = "Save",
    saveIcon: SaveIcon = PhFloppyDiskDuotone,
    onSave,
    onDelete,
    wide = false,
    children,
  }: Props = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let saving = $state(false);

  $effect(() => {
    if (open && !dialogEl?.open) dialogEl?.showModal();
    else if (!open && dialogEl?.open) dialogEl.close();
  });

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (!canSave || saving) return;
    saving = true;
    try {
      if (await onSave()) open = false;
    } finally {
      saving = false;
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="modal"
  onclose={() => (open = false)}
  data-testid="form-dialog">
  <!-- A form, so Enter saves. Only the fields scroll, so the buttons can always be reached. -->
  <form
    class="modal-box flex max-h-[90dvh] flex-col p-0"
    class:max-w-3xl={wide}
    onsubmit={save}>
    <h3 class="border-base-300 border-b px-6 py-4 text-lg font-bold">{title}</h3>

    <div class="flex min-h-0 grow flex-col gap-2 overflow-y-auto px-6 py-4">
      {#if open}
        {@render children()}
      {/if}
    </div>

    <div class="border-base-300 flex items-center gap-2 border-t px-6 py-4">
      {#if onDelete}
        <Delete
          class="btn-sm btn-outline"
          callback={async () => {
            await onDelete();
            open = false;
          }} />
      {/if}
      <button type="button" class="btn btn-sm ml-auto" onclick={() => (open = false)}>
        Cancel
      </button>
      <button type="submit" class="btn btn-sm btn-primary" disabled={!canSave || saving}>
        <SaveIcon />
        {saveLabel}
      </button>
    </div>
  </form>
  <form method="dialog" class="modal-backdrop">
    <button aria-label="Close">close</button>
  </form>
</dialog>
