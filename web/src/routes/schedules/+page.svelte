<script lang="ts">
  import type { NumberedPlaylist, Schedule } from "#lib/client/index.js";

  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
  import PhNotePencilDuotone from "~icons/ph/note-pencil-duotone";
  import PhPlusDuotone from "~icons/ph/plus-duotone";

  import { onMount } from "svelte";

  import {
    delSchedule,
    listPlaylistsNumbered,
    listSchedules,
    newSchedule,
  } from "#lib/client/index.js";
  import FormDialog from "#lib/components/FormDialog.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import { notify } from "#lib/utils.js";

  const DAYS = [
    ["monday", "Mon"],
    ["tuesday", "Tue"],
    ["wednesday", "Wed"],
    ["thursday", "Thu"],
    ["friday", "Fri"],
    ["saturday", "Sat"],
    ["sunday", "Sun"],
  ] as const;

  /** A date as the server has them, `2026-12-01`, on this computer's calendar */
  const isoDate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  /** Every evening for a month from today, playing the first playlist */
  function newScheduleDefaults(): Schedule {
    const today = new Date();
    const later = new Date(today.getFullYear(), today.getMonth() + 1, today.getDate());
    return {
      name: "",
      enabled: true,
      playlist_id: playlists[0]?.id ?? 0,
      start_date: isoDate(today),
      end_date: isoDate(later),
      start_time: "17:00",
      end_time: "22:00",
      monday: true,
      tuesday: true,
      wednesday: true,
      thursday: true,
      friday: true,
      saturday: true,
      sunday: true,
    };
  }

  let schedules: Schedule[] = $state([]);
  let playlists: NumberedPlaylist[] = $state([]);

  /** What's in the dialog, and the name it had, if it's one that's already there */
  let editing: Schedule = $state(newScheduleDefaults());
  let editingName: string | undefined = $state();
  let dialogOpen = $state(false);

  onMount(async () => {
    await Promise.all([loadSchedules(), loadPlaylists()]);
  });

  const loadSchedules = async () => {
    const { data, error } = await listSchedules();
    schedules = data ?? [];
    if (error) notify(`${error.error}`, "error");
  };

  const loadPlaylists = async () => {
    const { data, error } = await listPlaylistsNumbered();
    playlists = data ?? [];
    if (error) notify(`${error.error}`, "error");
  };

  const getPlaylistName = (id: number) => playlists.find((p) => p.id == id)?.name ?? "Unknown";

  const addSchedule = () => {
    editing = newScheduleDefaults();
    editingName = undefined;
    dialogOpen = true;
  };

  const editSchedule = (s: Schedule) => {
    editing = { ...s };
    editingName = s.name;
    dialogOpen = true;
  };

  const nameTaken = $derived(
    editing.name.trim() !== editingName &&
      schedules.some((s) => s.name === editing.name.trim()),
  );

  const saveSchedule = async () => {
    const name = editing.name.trim();
    const { error } = await newSchedule({ body: { ...editing, name } });
    if (error) {
      notify(`${error.error}`, "error");
      return false;
    }
    // Schedules are kept by name, so a renamed one would otherwise be there twice
    if (editingName !== undefined && editingName !== name) {
      const { error } = await delSchedule({ path: { schedule: editingName } });
      if (error) notify(`Saved as ${name}, but ${editingName} is still there`, "error");
    }
    notify(`Saved ${name}`, "success");
    await loadSchedules();
    return true;
  };

  const removeSchedule = async () => {
    if (editingName === undefined) return;
    const { error } = await delSchedule({ path: { schedule: editingName } });
    if (error) notify(`${error.error}`, "error");
    await loadSchedules();
  };

  const daysOf = (s: Schedule) =>
    DAYS.every(([day]) => s[day])
      ? "Every day"
      : DAYS.filter(([day]) => s[day])
          .map(([, short]) => short)
          .join(" ");
</script>

<svelte:head>
  <title>LEDPlayr: Schedules</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Manage Schedules</h1>

  <Panel title="Schedules">
    {#snippet headerRight()}
      <div class="flex gap-2">
        <button class="btn btn-sm" onclick={loadSchedules} aria-label="Refresh">
          <PhArrowsClockwise />
        </button>
        <button class="btn btn-primary btn-sm" onclick={addSchedule}>
          <PhPlusDuotone /> New schedule
        </button>
      </div>
    {/snippet}

    {#if schedules.length > 0}
      <table class="table">
        <thead class="hidden sm:table-header-group">
          <tr>
            <th>Name</th>
            <th>On</th>
            <th>Playlist</th>
            <th>Dates</th>
            <th>Times</th>
            <th>Days</th>
            <th></th>
          </tr>
        </thead>
        <tbody class="grid grid-cols-1 gap-2 sm:table-row-group">
          {#each schedules as row (row.name)}
            <tr
              class="hover:bg-base-300 card mb-4 flex flex-col border sm:table-row sm:border-none"
              data-testid="schedule-row">
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Name:</span>
                {row.name}
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">On:</span>
                {row.enabled ? "Yes" : "No"}
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Playlist:</span>
                {getPlaylistName(row.playlist_id)}
              </td>
              <td class="flex flex-row tabular-nums sm:table-cell">
                <span class="grow font-semibold sm:hidden">Dates:</span>
                {row.start_date} – {row.end_date}
              </td>
              <td class="flex flex-row tabular-nums sm:table-cell">
                <span class="grow font-semibold sm:hidden">Times:</span>
                {row.start_time}–{row.end_time}
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Days:</span>
                {daysOf(row)}
              </td>
              <td class="sm:table-cell sm:w-16">
                <button
                  onclick={() => editSchedule(row)}
                  class="btn btn-sm w-full sm:w-auto"
                  aria-label="Edit {row.name}">
                  <PhNotePencilDuotone /> <span class="sm:hidden">Edit</span>
                </button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    {:else}
      <p class="italic">No schedules yet. Press New schedule to make one.</p>
    {/if}
  </Panel>
</div>

<FormDialog
  bind:open={dialogOpen}
  title={editingName === undefined ? "New Schedule" : `Edit ${editingName}`}
  canSave={!!editing.name.trim() && !nameTaken && editing.start_time < editing.end_time}
  onSave={saveSchedule}
  onDelete={editingName === undefined ? undefined : removeSchedule}>
  <label class="input w-full">
    <span class="label">Name</span>
    <input type="text" bind:value={editing.name} placeholder="Evening" required />
  </label>
  {#if nameTaken}
    <p class="text-error text-sm">There's already a schedule called {editing.name.trim()}.</p>
  {/if}

  <label class="label w-fit gap-2">
    <input type="checkbox" bind:checked={editing.enabled} class="toggle" />
    Turned on
  </label>

  <label class="select w-full">
    <span class="label">Playlist</span>
    <select bind:value={editing.playlist_id}>
      {#each playlists as p (p.id)}
        <option value={p.id}>{p.name}</option>
      {/each}
    </select>
  </label>

  <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
    <label class="input w-full">
      <span class="label">From</span>
      <input type="date" bind:value={editing.start_date} />
    </label>
    <label class="input w-full">
      <span class="label">Until</span>
      <input type="date" bind:value={editing.end_date} />
    </label>
    <label class="input w-full">
      <span class="label">Starts</span>
      <input type="time" bind:value={editing.start_time} />
    </label>
    <label class="input w-full">
      <span class="label">Ends</span>
      <input type="time" bind:value={editing.end_time} />
    </label>
  </div>
  {#if editing.start_time >= editing.end_time}
    <p class="text-error text-sm">
      It has to end after it starts, on the same day: a show can't run past midnight.
    </p>
  {/if}

  <fieldset class="flex flex-wrap gap-x-4 gap-y-1">
    <legend class="mb-1 text-sm opacity-70">On</legend>
    {#each DAYS as [day, short] (day)}
      <label class="label gap-1">
        <input type="checkbox" class="checkbox checkbox-sm" bind:checked={editing[day]} />
        {short}
      </label>
    {/each}
  </fieldset>
</FormDialog>
