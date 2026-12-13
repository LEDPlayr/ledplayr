<script lang="ts">
  import type { Dictionary } from "#lib/lipSync.js";

  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";

  import { onMount } from "svelte";

  import { keyOf, shapesOf } from "#lib/lipSync.js";

  /**
   * A word of lyrics, and the shapes the mouth makes for it. A word the dictionary doesn't
   * know can be given a spelling that sounds the same. Needs a new one each time it's opened.
   */
  interface Props {
    word: string;
    dictionary: Dictionary;
    /** The track's spellings */
    spellings: Record<string, string>;
    /** Gives the word a spelling, or takes it away when it's empty */
    onSave: (spelling: string) => void;
    onClose: () => void;
  }
  const { word, dictionary, spellings, onSave, onClose }: Props = $props();

  // Only read when it opens
  // svelte-ignore state_referenced_locally
  const had = spellings[keyOf(word)] ?? "";
  let spelling = $state(had);
  let dialog: HTMLDialogElement | undefined = $state();

  const inDictionary = $derived(shapesOf(word, dictionary).known);
  const shapes = $derived(
    shapesOf(word, dictionary, spelling.trim() ? { [keyOf(word)]: spelling } : {}).shapes,
  );

  onMount(() => dialog?.showModal());
</script>

<dialog bind:this={dialog} class="modal" onclose={onClose}>
  <div class="modal-box flex flex-col gap-3">
    <h3 class="text-lg font-bold">{word}</h3>

    <p class="text-sm">
      {#if inDictionary}
        This word is in the dictionary. A spelling can still change how it's sung.
      {:else}
        This word isn't in the dictionary, so its shapes are guessed from its letters. Give it a
        spelling that sounds the same, using words the dictionary knows.
      {/if}
    </p>
    <label class="input input-sm w-full">
      <span class="label">Sounds like</span>
      <input type="text" placeholder="Such as chilly for chilli" bind:value={spelling} />
    </label>
    <div class="flex flex-wrap gap-1" aria-label="Its mouth shapes">
      {#each shapes as shape, i (i)}
        <span class={["badge badge-sm", shape.held ? "badge-primary" : "badge-ghost"]}>
          {shape.shape}
        </span>
      {:else}
        <span class="text-sm opacity-70">No shapes: the mouth stays at rest.</span>
      {/each}
    </div>
    <p class="text-xs opacity-70">
      Held shapes, with a vowel, are coloured. A spelling is used for this word everywhere in
      these lyrics.
    </p>

    <div class="flex items-center gap-2">
      <button class="btn btn-sm ml-auto" onclick={() => dialog?.close()}>Cancel</button>
      <button
        class="btn btn-sm btn-primary"
        disabled={spelling.trim() === had}
        onclick={() => onSave(spelling)}>
        <PhFloppyDiskDuotone />
        Save
      </button>
    </div>
  </div>
</dialog>
