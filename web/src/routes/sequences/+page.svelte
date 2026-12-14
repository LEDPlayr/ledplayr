<script lang="ts">
  import type { Component } from "svelte";
  import type { SequenceMeta } from "#lib/client/index.js";

  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
  import PhCheckFatDuotone from "~icons/ph/check-fat-duotone";
  import PhClockCountdownDuotone from "~icons/ph/clock-countdown-duotone";
  import PhFireDuotone from "~icons/ph/fire-duotone";
  import PhNotePencilDuotone from "~icons/ph/note-pencil-duotone";
  import PhPlayDuotone from "~icons/ph/play-duotone";
  import PhUploadSimple from "~icons/ph/upload-simple";
  import PhWarningDuotone from "~icons/ph/warning-duotone";

  import prettyBytes from "pretty-bytes";
  import { onMount } from "svelte";

  import {
    delMedia,
    delSequence,
    fileUpload,
    getSequenceMeta,
    listMedia,
    listSequences,
    runSequence,
    updateSequence,
  } from "#lib/client/index.js";
  import Delete from "#lib/components/Delete.svelte";
  import FormDialog from "#lib/components/FormDialog.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import { formatDuration, sequenceName } from "#lib/nowPlaying.js";
  import { rebake } from "#lib/rebake.js";
  import { notify, updateStatus } from "#lib/utils.js";
  import { resolve } from "$app/paths";

  interface Upload {
    icon: Component;
    file: File;
    status: string;
    done: boolean;
  }

  let sequences: SequenceMeta[] = $state([]);
  let mediaFiles: string[] = $state([]);
  const outOfDate = $derived(sequences.filter((s) => s.out_of_date));
  /** What's being baked, and how far through it is */
  let baking: { name: string; fraction: number } | undefined = $state();

  /** The sequence in the dialog, and the audio chosen for it */
  let editing: SequenceMeta | undefined = $state();
  let editingAudio = $state("");
  let editOpen = $state(false);

  let uploads: Upload[] = $state([]);
  let uploadOpen = $state(false);

  onMount(async () => {
    await Promise.all([loadSequences(), loadMedia()]);
  });

  const loadSequences = async () => {
    const { data, error } = await listSequences();
    if (error) notify(`${error.error}`, "error");
    const metas = await Promise.all(
      (data ?? []).map(
        async (filename) => (await getSequenceMeta({ path: { filename } })).data,
      ),
    );
    sequences = metas.filter((m) => m !== undefined);
  };

  const loadMedia = async () => {
    const { data, error } = await listMedia();
    mediaFiles = data ?? [];
    if (error) notify(`${error.error}`, "error");
  };

  const lengthOf = (s: SequenceMeta) => formatDuration(s.frame_count * s.step_time_ms);
  const fpsOf = (s: SequenceMeta) => `${Math.round(1000 / s.step_time_ms)} fps`;

  const rebakeAll = async () => {
    const failed: string[] = [];
    // A project's chapters are all baked with it
    const done: string[] = [];
    for (const sequence of $state.snapshot(outOfDate)) {
      if (done.includes(sequence.name)) continue;
      baking = { name: sequence.name, fraction: 0 };
      const { error, sequences } = await rebake(sequence, (fraction) => {
        baking = { name: sequence.name, fraction };
      });
      done.push(...sequences);
      if (error) failed.push(`${sequence.name}: ${error}`);
    }
    baking = undefined;

    if (failed.length > 0) notify(`Couldn't bake ${failed.join(". ")}`, "error", 10000);
    else notify("Everything is up to date", "success");

    await loadSequences();
  };

  const editSequence = (s: SequenceMeta) => {
    editing = s;
    editingAudio = s.audio_track ?? "";
    editOpen = true;
  };

  const saveSequence = async () => {
    if (!editing) return false;
    const { error } = await updateSequence({
      path: { filename: editing.name },
      body: { audio_track: editingAudio || null },
    });
    if (error) {
      notify(`${error.error}`, "error");
      return false;
    }
    notify(`Saved ${sequenceName(editing.name)}`, "success");
    await loadSequences();
    return true;
  };

  const deleteSequence = async () => {
    if (!editing) return;
    const { error } = await delSequence({ path: { filename: editing.name } });
    if (error) notify(`${error.error}`, "error");
    await loadSequences();
  };

  const playSequence = async (name: string) => {
    const { error } = await runSequence({ path: { sequence: name } });
    if (error) notify(`${error.error}`, "error");
    else notify(`Playing ${sequenceName(name)}`, "success");
    await updateStatus();
  };

  const openUpload = () => {
    uploads = [];
    uploadOpen = true;
  };

  const uploadsChanged = (event: Event & { currentTarget: EventTarget & HTMLInputElement }) => {
    uploads = [...(event.currentTarget.files ?? [])].map((file) => ({
      icon: PhClockCountdownDuotone,
      file,
      status: "Waiting",
      done: false,
    }));
  };

  /** Uploads whatever hasn't gone yet. Closes only if everything has. */
  const uploadFiles = async () => {
    for (const u of uploads.filter((u) => !u.done)) {
      u.icon = PhUploadSimple;
      u.status = "Uploading…";
      const { error } = await fileUpload({ body: { file: u.file } });
      if (error) {
        u.icon = PhWarningDuotone;
        u.status = error.error || "Unknown error";
      } else {
        u.icon = PhCheckFatDuotone;
        u.status = "Uploaded";
        u.done = true;
      }
    }
    await Promise.all([loadSequences(), loadMedia()]);
    const failed = uploads.filter((u) => !u.done).length;
    if (failed === 0)
      notify(`Uploaded ${uploads.map((u) => u.file.name).join(", ")}`, "success");
    return failed === 0;
  };

  const deleteMedia = async (filename: string) => {
    const { error } = await delMedia({ path: { filename } });
    if (error) notify(`Couldn't delete ${filename}: ${error.error}`, "error");
    await loadMedia();
  };
</script>

<svelte:head>
  <title>LEDPlayr: Sequences</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Sequences</h1>

  {#if outOfDate.length > 0}
    <Panel title="Out of date">
      <p class="mb-3 text-sm">
        The layout may have changed since these were baked:
        <b>{outOfDate.map((s) => sequenceName(s.name)).join(", ")}</b>
      </p>
      {#if baking}
        <p class="text-sm">Baking {baking.name}</p>
        <progress
          class="progress progress-primary w-full max-w-xl"
          value={baking.fraction}
          max="1"></progress>
      {:else}
        <button class="btn btn-primary btn-sm" onclick={rebakeAll}>
          <PhFireDuotone />
          {outOfDate.length === 1 ? "Bake again" : "Bake them all again"}
        </button>
      {/if}
    </Panel>
  {/if}

  <Panel title="Sequences">
    {#snippet headerRight()}
      <div class="flex gap-2">
        <button class="btn btn-sm" onclick={loadSequences} aria-label="Refresh">
          <PhArrowsClockwise />
        </button>
        <button class="btn btn-primary btn-sm" onclick={openUpload}>
          <PhUploadSimple /> Upload
        </button>
      </div>
    {/snippet}

    {#if sequences.length > 0}
      <table class="table">
        <thead class="hidden sm:table-header-group">
          <tr>
            <th>Name</th>
            <th>Length</th>
            <th>Audio</th>
            <th>From</th>
            <th></th>
          </tr>
        </thead>
        <tbody class="grid grid-cols-1 gap-2 sm:table-row-group">
          {#each sequences as row (row.name)}
            <tr
              class="hover:bg-base-300 card mb-4 flex flex-col border sm:table-row sm:border-none"
              data-testid="sequence-row">
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Name:</span>
                {sequenceName(row.name)}
              </td>
              <td class="flex flex-row tabular-nums sm:table-cell">
                <span class="grow font-semibold sm:hidden">Length:</span>
                <span>{lengthOf(row)} <span class="opacity-60">at {fpsOf(row)}</span></span>
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">Audio:</span>
                {row.audio_track ?? "None"}
              </td>
              <td class="flex flex-row sm:table-cell">
                <span class="grow font-semibold sm:hidden">From:</span>
                <span>
                  {row.source_project ? `Baked from ${row.source_project}` : "Imported"}
                  {#if row.out_of_date}
                    <span class="badge badge-warning badge-sm">Out of date</span>
                  {/if}
                </span>
              </td>
              <td class="grid grid-cols-2 gap-2 sm:table-cell sm:w-28 sm:whitespace-nowrap">
                <button
                  class="btn btn-sm"
                  onclick={() => playSequence(row.name)}
                  aria-label="Play {sequenceName(row.name)}">
                  <PhPlayDuotone /> <span class="sm:hidden">Play</span>
                </button>
                <button
                  class="btn btn-sm"
                  onclick={() => editSequence(row)}
                  aria-label="Edit {sequenceName(row.name)}">
                  <PhNotePencilDuotone /> <span class="sm:hidden">Edit</span>
                </button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    {:else}
      <p class="italic">
        No sequences yet. Upload one, or bake one in the <a
          class="link"
          href={resolve("/editor")}>
          Sequence Editor
        </a>.
      </p>
    {/if}
  </Panel>

  <Panel title="Audio Files">
    {#if mediaFiles.length > 0}
      <ul class="flex flex-col">
        {#each mediaFiles as file (file)}
          <li class="border-base-300 flex items-center justify-between border-b py-1">
            <span>{file}</span>
            <Delete
              showText={false}
              class="btn-sm btn-ghost"
              callback={() => deleteMedia(file)}
              aria-label={`Delete ${file}`} />
          </li>
        {/each}
      </ul>
    {:else}
      <p class="opacity-60">No audio files yet.</p>
    {/if}
    <p class="mt-2 text-sm opacity-60">
      MP3, WAV or FLAC, uploaded with the sequences. A sequence's audio plays with it on the
      player.
    </p>
  </Panel>
</div>

<FormDialog
  bind:open={uploadOpen}
  title="Upload Sequences or Audio"
  saveLabel="Upload"
  saveIcon={PhUploadSimple}
  canSave={uploads.some((u) => !u.done)}
  onSave={uploadFiles}>
  <input
    onchange={uploadsChanged}
    type="file"
    accept=".fseq,.mp3,.wav,.flac"
    multiple
    aria-label="Files to upload"
    class="file-input w-full" />
  <p class="text-sm opacity-60">
    Sequences (.fseq) from xLights or elsewhere, or audio for them.
  </p>
  {#if uploads.length > 0}
    <ul class="flex flex-col gap-1 text-sm" data-testid="uploads">
      {#each uploads as upload (upload.file.name)}
        <li class="flex items-center gap-2">
          <upload.icon class="shrink-0" />
          <span class="grow truncate">{upload.file.name}</span>
          <span class="opacity-60">{prettyBytes(upload.file.size)}</span>
          <span class:text-error={upload.icon === PhWarningDuotone}>{upload.status}</span>
        </li>
      {/each}
    </ul>
  {/if}
</FormDialog>

<FormDialog
  bind:open={editOpen}
  title={editing ? `Edit ${sequenceName(editing.name)}` : ""}
  onSave={saveSequence}
  onDelete={deleteSequence}>
  {#if editing}
    {#if editing.out_of_date}
      <div role="alert" class="alert alert-warning">
        <span>
          The layout may have changed since this was baked from <b>{editing.source_project}</b>.
        </span>
      </div>
    {/if}

    <label class="select w-full">
      <span class="label">Audio</span>
      <select bind:value={editingAudio}>
        <option value="">None</option>
        {#each mediaFiles as file (file)}
          <option value={file}>{file}</option>
        {/each}
      </select>
    </label>

    <table class="table-sm table">
      <tbody>
        <tr><th>File</th><td>{editing.name}</td></tr>
        <tr>
          <th>Length</th>
          <td>{lengthOf(editing)}, {editing.frame_count} frames at {fpsOf(editing)}</td>
        </tr>
        <tr><th>Channels</th><td>{editing.channel_count}</td></tr>
        <tr>
          <th>From</th>
          <td>
            {editing.source_project ? `Baked from ${editing.source_project}` : "Imported"}
          </td>
        </tr>
        {#each Object.entries(editing.variables) as [k, v] (k)}
          <tr><th>{k}</th><td>{v}</td></tr>
        {/each}
      </tbody>
    </table>
  {/if}
</FormDialog>
