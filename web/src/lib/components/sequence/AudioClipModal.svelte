<script lang="ts">
  import type { AudioClip } from "#lib/sequenceProject.js";

  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
  import PhTrashDuotone from "~icons/ph/trash-duotone";

  import { onMount } from "svelte";

  import { decodeAudio } from "#lib/audioDecode.js";

  /** Add an audio clip, or change or delete one. Needs a new one each time it's
   * opened. */
  interface Props {
    /** Left out to add one */
    clip: AudioClip | undefined;
    /** Every other audio clip, which this one can't overlap */
    others: AudioClip[];
    mediaFiles: string[];
    stepTimeMs: number;
    /** Where a new one goes */
    defaultStart: number;
    onSave: (clip: Omit<AudioClip, "id">) => void;
    onDelete: () => void;
    onClose: () => void;
  }
  const {
    clip,
    others,
    mediaFiles,
    stepTimeMs,
    defaultStart,
    onSave,
    onDelete,
    onClose,
  }: Props = $props();

  // Only read when it opens
  // svelte-ignore state_referenced_locally
  let file = $state(clip?.file ?? mediaFiles[0]);
  // svelte-ignore state_referenced_locally
  let startFrame = $state(clip?.start_frame ?? defaultStart);
  // svelte-ignore state_referenced_locally
  let lengthFrames = $state(clip?.length_frames ?? 100);
  // svelte-ignore state_referenced_locally
  let offsetSeconds = $state(clip?.source_offset_seconds ?? 0);
  let fileSeconds: number | undefined = $state();
  let dialog: HTMLDialogElement | undefined = $state();

  const seconds = (frames: number) => ((frames * stepTimeMs) / 1000).toFixed(1);
  const overlaps = $derived(
    others.some(
      (o) =>
        startFrame < o.start_frame + o.length_frames &&
        o.start_frame < startFrame + lengthFrames,
    ),
  );
  const valid = $derived(
    !!file && startFrame >= 0 && lengthFrames >= 1 && offsetSeconds >= 0 && !overlaps,
  );

  /** A new clip plays the rest of the file */
  async function fit() {
    fileSeconds = undefined;
    if (!file) return;
    try {
      const { channelData, sampleRate } = await decodeAudio(file);
      fileSeconds = channelData.length / sampleRate;
    } catch {
      return;
    }
    if (!clip) {
      const ms = (fileSeconds - offsetSeconds) * 1000;
      lengthFrames = Math.max(1, Math.round(ms / stepTimeMs));
    }
  }

  onMount(() => {
    dialog?.showModal();
    fit();
  });
</script>

<dialog bind:this={dialog} class="modal" onclose={onClose}>
  <div class="modal-box flex flex-col gap-3">
    <h3 class="text-lg font-bold">{clip ? "Edit Audio Clip" : "Add Audio Clip"}</h3>

    <label class="select select-sm w-full">
      <span class="label">File</span>
      <select bind:value={file} onchange={fit}>
        {#each mediaFiles as f (f)}
          <option value={f}>{f}</option>
        {/each}
      </select>
    </label>
    <label class="input input-sm w-full">
      <span class="label">Start from (s)</span>
      <input type="number" min="0" step="0.1" bind:value={offsetSeconds} onchange={fit} />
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
      Plays for {seconds(lengthFrames)}s from {seconds(startFrame)}s into the sequence.
      {#if fileSeconds !== undefined}
        The file is {fileSeconds.toFixed(1)}s long.
      {/if}
    </p>
    {#if overlaps}
      <p class="text-error text-sm">It overlaps another audio clip.</p>
    {/if}

    <div class="flex items-center gap-2">
      {#if clip}
        <button class="btn btn-sm btn-error btn-outline" onclick={onDelete}>
          <PhTrashDuotone />
          Delete
        </button>
      {/if}
      <button class="btn btn-sm ml-auto" onclick={() => dialog?.close()}>Cancel</button>
      <button
        class="btn btn-sm btn-primary"
        disabled={!valid}
        onclick={() => {
          if (!file) return;
          onSave({
            file,
            start_frame: startFrame,
            length_frames: lengthFrames,
            source_offset_seconds: offsetSeconds,
          });
        }}>
        <PhFloppyDiskDuotone />
        {clip ? "Save" : "Add"}
      </button>
    </div>
  </div>
</dialog>
