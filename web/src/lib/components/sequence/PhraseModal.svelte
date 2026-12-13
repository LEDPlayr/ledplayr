<script lang="ts">
  import type { Phrase, Timed } from "#lib/lipSync.js";

  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
  import PhTrashDuotone from "~icons/ph/trash-duotone";

  import { onMount } from "svelte";

  import { wordsIn } from "#lib/lipSync.js";

  /** Add a phrase of lyrics, or change or delete one. Needs a new one each time it's opened. */
  interface Props {
    /** Left out to add one */
    phrase: Phrase | undefined;
    /** The track's other phrases, which this one can't overlap */
    others: Phrase[];
    stepTimeMs: number;
    /** Where a new one goes */
    defaultSpan: Timed;
    onSave: (text: string, span: Timed) => void;
    onDelete: () => void;
    onClose: () => void;
  }
  const { phrase, others, stepTimeMs, defaultSpan, onSave, onDelete, onClose }: Props =
    $props();

  // Only read when it opens
  // svelte-ignore state_referenced_locally
  let text = $state(phrase?.text ?? "");
  // svelte-ignore state_referenced_locally
  let startFrame = $state(phrase?.start_frame ?? defaultSpan.start_frame);
  // svelte-ignore state_referenced_locally
  let lengthFrames = $state(phrase?.length_frames ?? defaultSpan.length_frames);
  let dialog: HTMLDialogElement | undefined = $state();

  const seconds = (frames: number) => ((frames * stepTimeMs) / 1000).toFixed(2);
  const overlaps = $derived(
    others.some(
      (o) =>
        startFrame < o.start_frame + o.length_frames &&
        o.start_frame < startFrame + lengthFrames,
    ),
  );
  const words = $derived(wordsIn(text));
  const valid = $derived(
    words.length > 0 && startFrame >= 0 && lengthFrames >= words.length && !overlaps,
  );
  const changed = $derived(
    !phrase ||
      text !== phrase.text ||
      startFrame !== phrase.start_frame ||
      lengthFrames !== phrase.length_frames,
  );

  onMount(() => dialog?.showModal());
</script>

<dialog bind:this={dialog} class="modal" onclose={onClose}>
  <div class="modal-box flex flex-col gap-3">
    <h3 class="text-lg font-bold">{phrase ? "Edit Phrase" : "Add Phrase"}</h3>

    <label class="input input-sm w-full">
      <span class="label">Words</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input type="text" autofocus placeholder="As they're sung" bind:value={text} />
    </label>
    <div class="grid grid-cols-2 gap-2" title="Start and length are in frames">
      <label class="input input-sm">
        <span class="label">Start</span>
        <input type="number" min="0" bind:value={startFrame} />
      </label>
      <label class="input input-sm">
        <span class="label">Length</span>
        <input type="number" min="1" bind:value={lengthFrames} />
      </label>
    </div>
    <p class="text-sm opacity-70">
      Sung for {seconds(lengthFrames)}s from {seconds(startFrame)}s.
      {#if phrase && changed}
        Its words are spread evenly again, so drag them to fit the singing afterwards.
      {:else if !phrase}
        Its words are spread evenly. Then drag the lines between them to fit the singing.
      {/if}
    </p>
    {#if overlaps}
      <p class="text-error text-sm">It overlaps another phrase.</p>
    {:else if words.length > lengthFrames}
      <p class="text-error text-sm">It needs a frame for each word.</p>
    {/if}

    <div class="flex items-center gap-2">
      {#if phrase}
        <button class="btn btn-sm btn-error btn-outline" onclick={onDelete}>
          <PhTrashDuotone />
          Delete
        </button>
      {/if}
      <button class="btn btn-sm ml-auto" onclick={() => dialog?.close()}>Cancel</button>
      <button
        class="btn btn-sm btn-primary"
        disabled={!valid}
        onclick={() =>
          changed
            ? onSave(text.trim(), { start_frame: startFrame, length_frames: lengthFrames })
            : dialog?.close()}>
        <PhFloppyDiskDuotone />
        {phrase ? "Save" : "Add"}
      </button>
    </div>
  </div>
</dialog>
