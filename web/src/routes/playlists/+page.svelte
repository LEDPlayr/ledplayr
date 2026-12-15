<script lang="ts">
  import type { Playlist } from "#lib/client/index.js";

  import PhArrowFatDownDuotone from "~icons/ph/arrow-fat-down-duotone";
  import PhArrowFatUpDuotone from "~icons/ph/arrow-fat-up-duotone";
  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
  import PhLink from "~icons/ph/link";
  import PhLinkBreak from "~icons/ph/link-break";
  import PhPencilSimpleDuotone from "~icons/ph/pencil-simple-duotone";
  import PhPlayDuotone from "~icons/ph/play-duotone";
  import PhPlusCircleDuotone from "~icons/ph/plus-circle-duotone";
  import PhXBold from "~icons/ph/x-bold";

  import { onMount } from "svelte";

  import { ask } from "#lib/ask.svelte.js";
  import {
    delPlaylist,
    detachPlaylist,
    listPlaylists,
    listSequences,
    newPlaylist,
    runPlaylist,
    updatePlaylist,
  } from "#lib/client/index.js";
  import Empty from "#lib/components/Empty.svelte";
  import FormDialog from "#lib/components/FormDialog.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import { formatDuration, sequenceName } from "#lib/nowPlaying.js";
  import { notify, updateStatus } from "#lib/utils.js";
  import { resolve } from "$app/paths";

  const emptyPlaylist = (): Playlist => ({
    name: "",
    description: "",
    repeat: true,
    loop_count: 1,
    entries: [],
  });

  let playlists: Playlist[] = $state([]);
  let sequences: string[] = $state([]);
  /** Each sequence's length in seconds, as playlists give them */
  let durations: Record<string, number> = $state({});

  /** What's in the dialog, and the name it had, if it's one that's already there */
  let editing: Playlist = $state(emptyPlaylist());
  let editingName: string | undefined = $state();
  let dialogOpen = $state(false);
  let sequenceToAdd = $state("");

  onMount(async () => {
    await Promise.all([loadPlaylists(), loadSequences()]);
  });

  const loadPlaylists = async () => {
    const { data, error } = await listPlaylists();
    if (error) notify(`${error.error}`, "error");
    playlists = data ?? [];
  };

  const loadSequences = async () => {
    const { data: metas = [], error } = await listSequences();
    if (error) notify(`${error.error}`, "error");
    sequences = metas.map((m) => m.name);
    durations = Object.fromEntries(
      metas.map((m) => [m.name, (m.frame_count * m.step_time_ms) / 1000]),
    );
  };

  /** The sequences that play: a repeating one plays until the playlist's stopped, so none
   * after it ever do */
  function playedOf(p: Playlist) {
    const on = p.entries.filter((e) => e.enabled);
    const repeating = on.findIndex((e) => !e.play_once);
    return { oneShots: repeating < 0 ? on : on.slice(0, repeating), repeating: on[repeating] };
  }

  const secondsOf = (e: Playlist["entries"][number]) =>
    e.duration ?? durations[e.sequence] ?? 0;

  /** How long it plays for, once round, or until it gets to the sequence that repeats */
  function describeLength(p: Playlist): string {
    const { oneShots, repeating } = playedOf(p);
    const length = formatDuration(
      oneShots.reduce((sum, e) => sum + secondsOf(e) * (e.times ?? 1), 0) * 1000,
    );
    if (!repeating) return length;
    const name = sequenceName(repeating.sequence);
    return oneShots.length > 0 ? `${length}, then ${name} on repeat` : `${name} on repeat`;
  }

  /** Whether the entry at `i` is after one that repeats, so never plays */
  function neverPlays(p: Playlist, i: number): boolean {
    const entry = p.entries[i];
    return entry.enabled && p.entries.slice(0, i).some((e) => e.enabled && !e.play_once);
  }

  /** A repeating sequence keeps it going, however many times it's set to go round */
  const playsFor = (p: Playlist) =>
    p.repeat || playedOf(p).repeating
      ? "Until it's stopped"
      : p.loop_count === 1
        ? "Once"
        : `${p.loop_count} times`;

  type Plays = "once" | "times" | "repeat";
  /** How an entry plays: once, several times in a row, or until the playlist's stopped */
  const playsOf = (e: Playlist["entries"][number]): Plays =>
    !e.play_once ? "repeat" : (e.times ?? 1) > 1 ? "times" : "once";
  function setPlays(e: Playlist["entries"][number], plays: Plays) {
    e.play_once = plays !== "repeat";
    e.times = plays === "times" ? Math.max(2, e.times ?? 1) : 1;
  }

  const addPlaylist = () => {
    editing = emptyPlaylist();
    editingName = undefined;
    sequenceToAdd = "";
    dialogOpen = true;
  };

  const editPlaylist = (p: Playlist) => {
    editing = $state.snapshot(p);
    editingName = p.name;
    sequenceToAdd = "";
    dialogOpen = true;
  };

  const nameTaken = $derived(
    editing.name.trim() !== editingName &&
      playlists.some((p) => p.name === editing.name.trim()),
  );

  const savePlaylist = async () => {
    const body = { ...editing, name: editing.name.trim() };
    // Updating with a new name renames it, so schedules that play it still do
    const { error } =
      editingName === undefined
        ? await newPlaylist({ body })
        : await updatePlaylist({ path: { playlist: editingName }, body });
    if (error) {
      notify(`${error.error}`, "error");
      return false;
    }
    notify(`Saved ${body.name}`, "success");
    await loadPlaylists();
    return true;
  };

  const removePlaylist = async () => {
    if (editingName === undefined) return;
    const { error } = await delPlaylist({ path: { playlist: editingName } });
    if (error) notify(`${error.error}`, "error");
    await loadPlaylists();
  };

  /** Whether the playlist's baked from a project, which decides what's in it */
  const linked = $derived(!!editing.source_project);

  const detach = async () => {
    if (editingName === undefined || !editing.source_project) return;
    const project = editing.source_project;
    if (
      !(await ask({
        message: `Detach ${editingName} from ${project}?`,
        detail: `Baking ${project} won't change ${editingName} any more, and makes a new playlist instead.`,
        yes: "Detach it",
      }))
    )
      return;
    const { error } = await detachPlaylist({ path: { playlist: editingName } });
    if (error) {
      notify(`${error.error}`, "error");
      return;
    }
    editing.source_project = undefined;
    notify(`${editingName} is an ordinary playlist now`, "success");
    await loadPlaylists();
  };

  const addSequence = () => {
    if (!sequenceToAdd) return;
    editing.entries.push({
      sequence: sequenceToAdd,
      enabled: true,
      play_once: true,
      duration: durations[sequenceToAdd],
    });
    sequenceToAdd = "";
  };

  const move = (from: number, to: number) => {
    const [entry] = editing.entries.splice(from, 1);
    editing.entries.splice(to, 0, entry);
  };

  const playPlaylist = async (name: string) => {
    const { error } = await runPlaylist({ path: { playlist: name } });
    if (error) notify(`${error.error}`, "error");
    else notify(`Playing ${name}`, "success");
    await updateStatus();
  };
</script>

<svelte:head>
  <title>LEDPlayr: Playlists</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Playlists</h1>

  <Panel title="Playlists">
    {#snippet headerRight()}
      <div class="flex gap-2">
        <button class="btn btn-sm btn-square" onclick={loadPlaylists} aria-label="Refresh">
          <PhArrowsClockwise />
        </button>
        <button class="btn btn-primary btn-sm" onclick={addPlaylist}>
          <PhPlusCircleDuotone /> New playlist
        </button>
      </div>
    {/snippet}

    {#if playlists.length > 0}
      <table class="table">
        <thead class="hidden sm:table-header-group">
          <tr>
            <th>Name</th>
            <th>Sequences</th>
            <th>Length</th>
            <th>Plays</th>
            <th></th>
          </tr>
        </thead>
        <tbody class="grid grid-cols-1 gap-2 sm:table-row-group">
          {#each playlists as row (row.name)}
            <tr
              class="hover:bg-base-300 card mb-4 flex flex-col border sm:table-row sm:border-none"
              data-testid="playlist-row">
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Name:</span>
                <span>
                  {row.name}
                  {#if row.source_project}
                    <!-- A long name is cut short; the title has all of it -->
                    <span
                      class="badge badge-sm badge-ghost ml-1 max-w-48"
                      title="Made from the project {row.source_project}">
                      <PhLink class="shrink-0" />
                      <span class="truncate">{row.source_project}</span>
                    </span>
                  {/if}
                  {#if row.description}
                    <span class="block text-sm opacity-60">{row.description}</span>
                  {/if}
                </span>
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Sequences:</span>
                {row.entries.map((e) => sequenceName(e.sequence)).join(", ") || "None"}
              </td>
              <td class="flex flex-row tabular-nums sm:table-cell">
                <span class="grow font-semibold sm:hidden">Length:</span>
                {describeLength(row)}
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Plays:</span>
                {playsFor(row)}
              </td>
              <td class="grid grid-cols-2 gap-2 sm:table-cell sm:w-28 sm:whitespace-nowrap">
                <button
                  class="btn btn-secondary btn-sm"
                  onclick={() => playPlaylist(row.name)}
                  aria-label="Play {row.name}">
                  <PhPlayDuotone /> <span class="sm:hidden">Play</span>
                </button>
                <button
                  class="btn btn-sm"
                  onclick={() => editPlaylist(row)}
                  aria-label="Edit {row.name}">
                  <PhPencilSimpleDuotone /> <span class="sm:hidden">Edit</span>
                </button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    {:else}
      <Empty>No playlists yet. Press New playlist to make one.</Empty>
    {/if}
  </Panel>
</div>

<FormDialog
  bind:open={dialogOpen}
  wide
  title={editingName === undefined ? "New Playlist" : `Edit ${editingName}`}
  canSave={!!editing.name.trim() && !nameTaken}
  onSave={savePlaylist}
  onDelete={editingName === undefined ? undefined : removePlaylist}>
  <label class="input w-full">
    <span class="label">Name</span>
    <input type="text" bind:value={editing.name} placeholder="Evening" required />
  </label>
  {#if nameTaken}
    <p class="text-error text-sm">There's already a playlist called {editing.name.trim()}.</p>
  {/if}

  <label class="input w-full">
    <span class="label">Description</span>
    <input type="text" bind:value={editing.description} placeholder="Optional" />
  </label>

  <div class="flex flex-wrap items-center gap-4">
    <label class="label gap-2">
      <input type="checkbox" bind:checked={editing.repeat} class="toggle" />
      Repeat until stopped
    </label>
    {#if !editing.repeat}
      <label class="input input-sm w-40">
        <span class="label">Times</span>
        <input type="number" min={1} bind:value={editing.loop_count} />
      </label>
    {/if}
  </div>

  {#if linked}
    <div class="alert alert-info alert-soft text-sm" data-testid="linked">
      <PhLink class="size-5 shrink-0" />
      <span class="grow">
        Made from <b>{editing.source_project}</b>, from its markers, so its sequences change in
        the editor, and baking it updates them.
      </span>
      <div class="flex gap-2">
        <a
          class="btn btn-sm"
          href={resolve("/editor/[name]", { name: editing.source_project ?? "" })}>
          Open {editing.source_project}
        </a>
        <button type="button" class="btn btn-sm" onclick={detach}>
          <PhLinkBreak /> Detach
        </button>
      </div>
    </div>
  {/if}

  <h4 class="mt-2 font-semibold">
    Sequences
    <span class="text-sm font-normal opacity-60">
      · {describeLength(editing)}
    </span>
  </h4>
  <!-- A linked playlist's sequences are the project's chapters -->
  <fieldset class="contents" disabled={linked}>
    {#if editing.entries.length > 0}
      <ul class="flex flex-col gap-1" data-testid="playlist-entries">
        {#each editing.entries as entry, i (i)}
          <li
            class="border-base-300 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2">
            <label class="label grow gap-2" class:opacity-50={!entry.enabled}>
              <input
                type="checkbox"
                class="checkbox checkbox-sm"
                bind:checked={entry.enabled}
                aria-label="Play {sequenceName(entry.sequence)}" />
              <span class="text-base-content">{sequenceName(entry.sequence)}</span>
              {#if secondsOf(entry)}
                <span class="text-sm tabular-nums">
                  {formatDuration(secondsOf(entry) * 1000)}
                </span>
              {/if}
            </label>
            {#if neverPlays(editing, i)}
              <span class="text-warning w-full text-sm" data-testid="never-plays">
                Never plays, as one before it is repeating.
              </span>
            {/if}
            <div class="join">
              <select
                class="select select-sm join-item w-auto"
                bind:value={() => playsOf(entry), (v) => setPlays(entry, v)}
                aria-label="When {sequenceName(entry.sequence)} plays">
                <option value="once">One shot</option>
                <option value="times">Several times</option>
                <option value="repeat">Repeating</option>
              </select>
              {#if playsOf(entry) === "times"}
                <label class="input input-sm join-item w-24">
                  <input
                    type="number"
                    min="2"
                    bind:value={entry.times}
                    aria-label="Times {sequenceName(entry.sequence)} plays" />
                  <span class="label">times</span>
                </label>
              {/if}
            </div>
            <div class="flex">
              <button
                type="button"
                class="btn btn-ghost btn-sm btn-square"
                disabled={i === 0}
                onclick={() => move(i, i - 1)}
                aria-label="Move {sequenceName(entry.sequence)} up">
                <PhArrowFatUpDuotone />
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm btn-square"
                disabled={i === editing.entries.length - 1}
                onclick={() => move(i, i + 1)}
                aria-label="Move {sequenceName(entry.sequence)} down">
                <PhArrowFatDownDuotone />
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm btn-square"
                onclick={() => editing.entries.splice(i, 1)}
                aria-label="Remove {sequenceName(entry.sequence)}">
                <PhXBold />
              </button>
            </div>
          </li>
        {/each}
      </ul>
    {:else}
      <Empty>Nothing in it yet. Choose a sequence below and press Add.</Empty>
    {/if}

    {#if !linked}
      <div class="join w-full">
        <label class="select select-sm join-item grow">
          <span class="label">Add</span>
          <select bind:value={sequenceToAdd} aria-label="Sequence to add">
            <option value="" disabled>Choose a sequence…</option>
            {#each sequences as s (s)}
              <option value={s}>{sequenceName(s)}</option>
            {/each}
          </select>
        </label>
        <button
          type="button"
          class="btn btn-sm join-item"
          disabled={!sequenceToAdd}
          onclick={addSequence}>
          <PhPlusCircleDuotone /> Add
        </button>
      </div>
    {/if}
  </fieldset>
</FormDialog>
