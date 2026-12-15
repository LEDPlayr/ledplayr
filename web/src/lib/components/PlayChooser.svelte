<!--
  @component
  Choose a playlist or sequence and play it on the lights now, for a one-off show or to test
  them. Whatever the player was doing stops, the scheduler included.
-->
<script lang="ts">
  import PhPlayDuotone from "~icons/ph/play-duotone";

  import { onMount } from "svelte";

  import { done, loadPlaylists, loadSequences } from "#lib/api.js";
  import { runPlaylist, runSequence } from "#lib/client/index.js";
  import { sequenceName } from "#lib/nowPlaying.js";
  import { playerStatus } from "#lib/stores.js";
  import { notify, updateStatus } from "#lib/utils.js";

  let { onplay }: { onplay?: () => void | Promise<void> } = $props();

  let playlists: string[] = $state([]);
  let sequences: string[] = $state([]);
  /** `playlist:<name>` or `sequence:<name>` */
  let chosen = $state("");
  let busy = $state(false);

  onMount(async () => {
    const [p, s] = await Promise.all([loadPlaylists(), loadSequences()]);
    playlists = (p ?? []).map((playlist) => playlist.name);
    sequences = (s ?? []).map((sequence) => sequence.name);
  });

  async function play() {
    const [kind, ...rest] = chosen.split(":");
    const name = rest.join(":");
    if (!name) return;
    busy = true;
    try {
      const shown = kind === "sequence" ? sequenceName(name) : name;
      const started =
        kind === "playlist"
          ? await runPlaylist({ path: { playlist: name } })
          : await runSequence({ path: { sequence: name } });
      if (done(started, `play ${shown}`)) notify(`Playing ${shown}`, "success");
      await updateStatus();
      await onplay?.();
    } finally {
      busy = false;
    }
  }
</script>

<div class="flex flex-col gap-1">
  <div class="join">
    <select
      class="select select-sm join-item min-w-52 grow"
      aria-label="Playlist or sequence to play"
      data-testid="play-choice"
      bind:value={chosen}>
      <option value="" disabled>Play a playlist or sequence…</option>
      {#if playlists.length > 0}
        <optgroup label="Playlists">
          {#each playlists as name (name)}
            <option value="playlist:{name}">{name}</option>
          {/each}
        </optgroup>
      {/if}
      {#if sequences.length > 0}
        <optgroup label="Sequences, once">
          {#each sequences as name (name)}
            <option value="sequence:{name}">{sequenceName(name)}</option>
          {/each}
        </optgroup>
      {/if}
    </select>
    <button
      class="btn btn-secondary btn-sm join-item"
      disabled={!chosen || busy}
      data-testid="play-chosen"
      onclick={play}>
      <PhPlayDuotone /> Play
    </button>
  </div>
  {#if $playerStatus === "scheduler" && chosen}
    <p class="text-xs opacity-70">This stops the scheduler until it's started again.</p>
  {/if}
</div>
