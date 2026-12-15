<!-- Shows the question from ask() (lib/ask.svelte.ts). Once, in the root layout. -->
<script lang="ts">
  import { asking } from "#lib/ask.svelte.js";
  import Delete from "#lib/components/Delete.svelte";

  let dialog: HTMLDialogElement | undefined = $state();
  const question = $derived(asking.current);

  $effect(() => {
    if (question && !dialog?.open) dialog?.showModal();
    if (!question && dialog?.open) dialog.close();
  });
</script>

<!-- Closing it any other way, such as with Escape, is a no -->
<dialog bind:this={dialog} class="modal" onclose={() => question?.answer(false)}>
  {#if question}
    <div class="modal-box">
      <h3 class="text-lg font-bold">{question.message}</h3>
      {#if question.detail}
        <p class="py-2">{question.detail}</p>
      {/if}
      <div class="modal-action">
        <button class="btn btn-sm" onclick={() => question.answer(false)}>
          {question.no ?? "Cancel"}
        </button>
        {#if question.deletes}
          <Delete yes text={question.yes} ondelete={() => question.answer(true)} />
        {:else}
          <button class="btn btn-sm btn-primary" onclick={() => question.answer(true)}>
            {question.yes}
          </button>
        {/if}
      </div>
    </div>
  {/if}
</dialog>
