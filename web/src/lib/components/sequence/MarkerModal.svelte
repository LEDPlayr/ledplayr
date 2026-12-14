<script lang="ts">
  import type { Marker } from "#lib/chapters.js";

  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
  import PhTrashDuotone from "~icons/ph/trash-duotone";

  import { onMount } from "svelte";

  /** Change or delete a marker. Needs a new one each time it's opened. */
  interface Props {
    marker: Marker;
    /** The other markers, which this one can't share a frame with */
    others: Marker[];
    stepTimeMs: number;
    /** Whether its chapter repeats, but its end doesn't lead back into its start */
    jumps: boolean;
    onSave: (changed: Omit<Marker, "id">) => void;
    onDelete: () => void;
    onClose: () => void;
  }
  const { marker, others, stepTimeMs, jumps, onSave, onDelete, onClose }: Props = $props();

  // Only read when it opens
  // svelte-ignore state_referenced_locally
  let name = $state(marker.name);
  // svelte-ignore state_referenced_locally
  let frame = $state(marker.frame);
  /** Once, several times in a row, or over and over until it's stopped */
  // svelte-ignore state_referenced_locally
  let plays: "once" | "times" | "repeat" = $state(
    marker.repeat ? "repeat" : (marker.times ?? 1) > 1 ? "times" : "once",
  );
  // svelte-ignore state_referenced_locally
  let times = $state(Math.max(2, marker.times ?? 2));
  let dialog: HTMLDialogElement | undefined = $state();

  const taken = $derived(others.some((m) => m.frame === frame));
  const valid = $derived(
    name.trim() !== "" && frame >= 0 && !taken && (plays !== "times" || times >= 2),
  );

  onMount(() => dialog?.showModal());
</script>

<dialog bind:this={dialog} class="modal" onclose={onClose}>
  <div class="modal-box flex flex-col gap-3">
    <h3 class="text-lg font-bold">Edit Marker</h3>

    <label class="input input-sm w-full">
      <span class="label">Chapter</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input type="text" autofocus bind:value={name} />
    </label>
    <label class="input input-sm w-full" title="In frames">
      <span class="label">Starts at</span>
      <input type="number" min="0" bind:value={frame} />
      <span class="label">{((frame * stepTimeMs) / 1000).toFixed(2)}s</span>
    </label>
    <div class="flex flex-wrap items-center gap-2">
      <div class="join" role="radiogroup" aria-label="How it plays">
        {#each [["once", "Plays once"], ["times", "Several times"], ["repeat", "Repeats"]] as [value, label] (value)}
          <input
            class="join-item btn btn-sm"
            type="radio"
            name="plays"
            aria-label={label}
            checked={plays === value}
            onchange={() => (plays = value as typeof plays)} />
        {/each}
      </div>
      {#if plays === "times"}
        <label class="input input-sm w-28">
          <input type="number" min="2" bind:value={times} aria-label="Times it plays" />
          <span class="label">times</span>
        </label>
      {/if}
    </div>
    <p class="text-sm opacity-70">
      The chapter runs until the next marker. Baked, it's a sequence of its own, in the
      project's playlist, where it {plays === "repeat"
        ? "plays over and over until the schedule ends"
        : plays === "times"
          ? `plays ${times} times in a row, then the next one starts`
          : "plays once, then the next one starts"}.
    </p>
    {#if plays !== "once" && jumps}
      <p class="text-warning text-sm" data-testid="loop-warning">
        Its last frame doesn't look like its first, so it may jump each time it goes round.
      </p>
    {/if}
    {#if taken}
      <p class="text-error text-sm">There's already a marker there.</p>
    {/if}

    <div class="flex items-center gap-2">
      <button class="btn btn-sm btn-error btn-outline" onclick={onDelete}>
        <PhTrashDuotone />
        Delete
      </button>
      <button class="btn btn-sm ml-auto" onclick={() => dialog?.close()}>Cancel</button>
      <button
        class="btn btn-sm btn-primary"
        disabled={!valid}
        onclick={() =>
          onSave({
            name: name.trim(),
            frame,
            repeat: plays === "repeat",
            times: plays === "times" ? times : 1,
          })}>
        <PhFloppyDiskDuotone />
        Save
      </button>
    </div>
  </div>
</dialog>
