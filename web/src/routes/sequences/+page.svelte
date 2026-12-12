<script lang="ts">
  import type { Component } from "svelte";
  import type { SequenceMeta } from "#lib/client/index.js";

  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
  import PhCheckFatDuotone from "~icons/ph/check-fat-duotone";
  import PhClockCountdownDuotone from "~icons/ph/clock-countdown-duotone";
  import PhFireDuotone from "~icons/ph/fire-duotone";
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
  import Panel from "#lib/components/Panel.svelte";
  import { outOfDateSequences, rebake } from "#lib/rebake.js";
  import { notify, updateStatus } from "#lib/utils.js";

  interface Upload {
    icon: Component;
    file: File;
    status: string;
  }

  let sequences: string[] = $state([]);
  let uploads: Upload[] = $state([]);
  let selectedSequenceName: string | undefined = $state();
  let selectedSequence: SequenceMeta | undefined = $state();
  let mediaFiles: string[] = $state([]);
  let selectedAudio: string | undefined = $state();

  let outOfDate: SequenceMeta[] = $state([]);
  /** What's being baked, and how far through it is */
  let baking: { name: string; fraction: number } | undefined = $state();

  onMount(async () => {
    await loadSequences();
    await loadMedia();
  });

  const loadSequences = async () => {
    const { data } = await listSequences();
    if (data) {
      sequences = data;
    } else {
      sequences = [];
    }
    outOfDate = await outOfDateSequences();
  };

  const rebakeAll = async () => {
    const failed: string[] = [];
    for (const sequence of $state.snapshot(outOfDate)) {
      baking = { name: sequence.name, fraction: 0 };
      const { error } = await rebake(sequence, (fraction) => {
        baking = { name: sequence.name, fraction };
      });
      if (error) failed.push(`${sequence.name}: ${error}`);
    }
    baking = undefined;

    if (failed.length > 0) notify(`Couldn't bake ${failed.join(". ")}`, "error", 10000);
    else notify("Everything is up to date", "success");

    await loadSequences();
    if (selectedSequenceName) {
      const { data } = await getSequenceMeta({ path: { filename: selectedSequenceName } });
      selectedSequence = data;
    }
  };

  const loadMedia = async () => {
    const { data, error } = await listMedia();
    if (data) {
      mediaFiles = data;
    } else {
      mediaFiles = [];
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  const uploadsChanged = (event: Event & { currentTarget: EventTarget & HTMLInputElement }) => {
    const fileInput = event.currentTarget;

    if (!fileInput.files) return;

    uploads = [];
    for (const f of fileInput.files) {
      uploads.push({ icon: PhClockCountdownDuotone, file: f, status: "Awaiting upload..." });
    }
  };

  const uploadFiles = async (event: Event) => {
    event.preventDefault();

    for (let u of uploads) {
      u.icon = PhUploadSimple;
      u.status = "Uploading...";
      const { data, error } = await fileUpload({
        body: {
          file: u.file,
        },
      });
      if (data) {
        u.icon = PhCheckFatDuotone;
        u.status = "Successful";
      }
      if (error) {
        u.icon = PhWarningDuotone;
        u.status = error.error || "Unknown error";
      }
    }

    await loadSequences();
  };

  const selectSequence = async (
    el: Event & { currentTarget: EventTarget & HTMLSelectElement },
  ) => {
    const filename = el.currentTarget.value;
    const { data } = await getSequenceMeta({ path: { filename } });
    if (data) {
      selectedSequence = data;
      selectedAudio = data.audio_track || "";
    }
  };

  const deleteSequence = async () => {
    if (!selectedSequenceName) return;
    const { data } = await delSequence({ path: { filename: selectedSequenceName } });
    if (data) {
      selectedSequenceName = "";
      selectedSequence = undefined;
      selectedAudio = undefined;
      await loadSequences();
    }
  };

  const saveAudioTrack = async () => {
    if (!selectedSequenceName) return;
    const audioTrack = selectedAudio || null;
    const { data } = await updateSequence({
      path: { filename: selectedSequenceName },
      body: { audio_track: audioTrack },
    });
    if (data) {
      // Reload sequence meta to confirm
      const { data: updated } = await getSequenceMeta({
        path: { filename: selectedSequenceName },
      });
      if (updated) {
        selectedSequence = updated;
      }
    }
  };

  const playSequence = async () => {
    if (!selectedSequenceName) return;
    const { error } = await runSequence({ path: { sequence: selectedSequenceName } });
    if (error) {
      notify(`${error.error}`, "error");
    } else {
      notify(`Playing ${selectedSequenceName.replace(/\.fseq$/i, "")}`, "success");
    }
    await updateStatus();
  };

  const deleteMedia = async (filename: string) => {
    const { data, error } = await delMedia({ path: { filename } });
    if (data) {
      await loadMedia();
    } else if (error) {
      notify(`Failed to delete ${filename}: ${error.error}`, "error");
    }
  };
</script>

<svelte:head>
  <title>LEDPlayr: Sequences</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Manage Sequences</h1>

  {#if outOfDate.length > 0}
    <Panel title="Out of date">
      <p class="mb-3 text-sm">
        The layout may have changed since these were baked:
        <b>{outOfDate.map((s) => s.name).join(", ")}</b>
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

  <Panel title="Upload Sequences or Audio Files" collapsible>
    <form onsubmit={uploadFiles}>
      <div class="grid-cols-2 gap-4 lg:grid">
        <div class="fieldset w-full max-w-xl">
          <input
            onchange={uploadsChanged}
            type="file"
            accept=".fseq,.mp3,.wav,.flac"
            multiple
            class="file-input w-full" />
        </div>

        <div>
          {#if uploads.length > 0}
            <h3 class="mt-4 text-lg lg:mt-0">To Upload</h3>
            <ul class="menu">
              {#each uploads as upload (upload.file.name)}
                <li>
                  <span>
                    <upload.icon />
                    {upload.file.name} - {prettyBytes(upload.file.size)} - {upload.status}
                  </span>
                </li>
              {/each}
            </ul>

            <label class="w-full max-w-xl py-4">
              <button type="submit" class="btn btn-ghost">
                Upload <PhUploadSimple />
              </button>
            </label>
          {/if}
        </div>
      </div>
    </form>
  </Panel>

  <Panel title="Manage Audio Files">
    <div class="grid-cols-2 gap-4 lg:grid">
      <div>
        <h3 class="text-lg">Uploaded Audio Files</h3>
        {#if mediaFiles.length > 0}
          <ul class="menu">
            {#each mediaFiles as file (file)}
              <li>
                <div class="flex items-center justify-between">
                  <span>{file}</span>
                  <Delete
                    showText={false}
                    callback={() => deleteMedia(file)}
                    aria-label={`Delete ${file}`} />
                </div>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="text-gray-500">No audio files uploaded yet.</p>
        {/if}
      </div>
      <div>
        <h3 class="text-lg">Audio File Info</h3>
        <p class="text-sm text-gray-600">
          Upload audio files above. Supported formats: MP3, WAV, FLAC. Audio files will play
          automatically when sequences with associated tracks are played.
        </p>
      </div>
    </div>
  </Panel>

  <Panel title="Edit Sequences">
    <div class="grid-cols-2 gap-4 lg:grid">
      <div class="join w-full max-w-xl">
        <label class="select w-full">
          <span class="label">Sequence</span>

          <select
            onchange={selectSequence}
            bind:value={selectedSequenceName}
            class="join-item grow">
            {#each sequences as seq (seq)}
              <option>{seq}</option>
            {/each}
          </select>
        </label>

        <button class="btn join-item" onclick={loadSequences}>
          <PhArrowsClockwise />
        </button>
      </div>
      {#if selectedSequence}
        <div>
          <h3 class="mt-4 text-lg lg:mt-0">Sequence Info.</h3>

          {#if selectedSequence.out_of_date}
            <div role="alert" class="alert alert-warning my-2">
              <span>
                The layout may have changed since this was baked from
                <b>{selectedSequence.source_project}</b>.
              </span>
            </div>
          {/if}

          <table class="table">
            <tbody>
              <tr><th>Name</th><td>{selectedSequence.name}</td></tr>
              <tr><th>Channel Count</th><td>{selectedSequence.channel_count}</td></tr>
              <tr><th>Number of Frames</th><td>{selectedSequence.frame_count}</td></tr>
              <tr><th>Step Time (ms)</th><td>{selectedSequence.step_time_ms}</td></tr>
              <tr>
                <th>Audio Track</th>
                <td>
                  <select bind:value={selectedAudio} class="select select-sm">
                    <option value="">None</option>
                    {#each mediaFiles as file (file)}
                      <option value={file}>{file}</option>
                    {/each}
                  </select>
                  <button onclick={saveAudioTrack} class="btn btn-sm btn-primary ml-2">
                    Save
                  </button>
                </td>
              </tr>
              {#each Object.entries(selectedSequence.variables) as [k, v] (k)}
                <tr><th>Variable {k}</th><td>{v}</td></tr>
              {/each}
            </tbody>
          </table>

          <div class="mt-4 grid grid-cols-2 gap-4">
            <Delete callback={deleteSequence} />

            <button class="btn btn-primary" onclick={playSequence}>
              <PhPlayDuotone />
              Play
            </button>
          </div>
        </div>
      {/if}
    </div>
  </Panel>
</div>
