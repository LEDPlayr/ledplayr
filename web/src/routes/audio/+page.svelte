<script lang="ts">
  import type { MediaDetails } from "#lib/client/index.js";

  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
  import PhDownloadSimple from "~icons/ph/download-simple";
  import PhPencilSimpleDuotone from "~icons/ph/pencil-simple-duotone";
  import PhUploadSimple from "~icons/ph/upload-simple";
  import PhWarningDuotone from "~icons/ph/warning-duotone";

  import prettyBytes from "pretty-bytes";
  import { onMount } from "svelte";

  import { ask } from "#lib/ask.svelte.js";
  import { forgetPeaks } from "#lib/audioPeaks.js";
  import { delMedia, fileUpload, listMedia, renameMedia } from "#lib/client/index.js";
  import AudioOverview from "#lib/components/AudioOverview.svelte";
  import Delete from "#lib/components/Delete.svelte";
  import Empty from "#lib/components/Empty.svelte";
  import FormDialog from "#lib/components/FormDialog.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import { formatDuration, sequenceName } from "#lib/nowPlaying.js";
  import { notify } from "#lib/utils.js";
  import { resolve } from "$app/paths";

  let files: MediaDetails[] = $state([]);
  const uploaded = $derived(files.filter((f) => !f.baked_from));
  const mixdowns = $derived(files.filter((f) => f.baked_from));
  /** How long files are that the server couldn't tell, once they've been decoded here */
  let decodedSeconds: Record<string, number> = $state({});

  let chosen: File[] = $state([]);
  let input: HTMLInputElement | undefined = $state();
  let uploading: string | undefined = $state();

  /** The file whose deletion is waiting to be confirmed, as something plays it */
  let confirming: string | undefined = $state();

  let renaming: string | undefined = $state();
  let newName = $state("");
  let renameOpen = $state(false);
  const nameTaken = $derived(
    newName.trim() !== renaming && files.some((f) => f.name === newName.trim()),
  );

  onMount(load);

  async function load() {
    const { data, error } = await listMedia();
    if (error) notify(`${error.error}`, "error");
    files = data ?? [];
  }

  const lengthOf = (f: MediaDetails) => {
    const seconds = f.seconds ?? decodedSeconds[f.name];
    return seconds === undefined ? undefined : formatDuration(seconds * 1000);
  };
  const inUse = (f: MediaDetails) => f.sequences.length > 0 || f.projects.length > 0;
  const list = (names: string[]) =>
    names.length <= 1
      ? names.join("")
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

  async function upload(event: Event) {
    event.preventDefault();
    for (const file of chosen) {
      const existing = files.find((f) => f.name === file.name);
      if (
        existing &&
        !(await ask({
          message: `There's already ${file.name}. Replace it?`,
          detail: inUse(existing) ? "What plays it will play the new one." : undefined,
          yes: "Replace it",
        }))
      )
        continue;
      uploading = file.name;
      const { error } = await fileUpload({ body: { file } });
      forgetPeaks(file.name);
      if (error) notify(`Couldn't upload ${file.name}: ${error.error}`, "error");
    }
    uploading = undefined;
    chosen = [];
    if (input) input.value = "";
    await load();
  }

  async function remove(name: string) {
    confirming = undefined;
    const { error } = await delMedia({ path: { filename: name } });
    forgetPeaks(name);
    if (error) notify(`Couldn't delete ${name}: ${error.error}`, "error");
    await load();
  }

  function openRename(name: string) {
    renaming = name;
    newName = name;
    renameOpen = true;
  }

  async function rename() {
    if (!renaming || newName.trim() === renaming) return true;
    const { error } = await renameMedia({
      path: { filename: renaming },
      body: { name: newName.trim() },
    });
    if (error) {
      notify(`${error.error}`, "error");
      return false;
    }
    forgetPeaks(renaming);
    notify(`Renamed ${renaming} to ${newName.trim()}`, "success");
    await load();
    return true;
  }
</script>

<svelte:head>
  <title>LEDPlayr: Audio</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Audio</h1>

  <Panel title="Upload Audio">
    <form onsubmit={upload} class="flex max-w-xl flex-col gap-3">
      <input
        bind:this={input}
        type="file"
        accept=".mp3,.wav,.flac"
        multiple
        class="file-input w-full"
        aria-label="Audio to upload"
        onchange={(e) => (chosen = [...(e.currentTarget.files ?? [])])} />
      <p class="text-base-content/70 text-sm">
        MP3, WAV or FLAC. Put it on a project's audio lane in the Sequence Editor, or choose it
        for a sequence on the Sequences page.
      </p>
      {#if uploading}
        <p class="text-sm">Uploading {uploading}</p>
        <progress class="progress progress-primary w-full"></progress>
      {:else}
        <button
          type="submit"
          class="btn btn-primary btn-sm w-fit"
          disabled={chosen.length === 0}>
          <PhUploadSimple /> Upload
        </button>
      {/if}
    </form>
  </Panel>

  <Panel title="Audio">
    {#snippet headerRight()}
      <button class="btn btn-sm btn-square" onclick={load} aria-label="Refresh">
        <PhArrowsClockwise />
      </button>
    {/snippet}
    {#if uploaded.length === 0}
      <Empty>No audio yet. Choose some files above and press Upload.</Empty>
    {:else}
      <ul class="grid grid-cols-1 gap-4 @3xl:grid-cols-2 @7xl:grid-cols-3">
        {#each uploaded as file (file.name)}
          <li
            class="bg-base-200 rounded-box flex min-w-0 flex-col gap-2 p-3"
            data-testid="audio-file">
            <div class="flex items-center gap-1">
              <h3 class="grow truncate font-semibold" title={file.name}>{file.name}</h3>
              <a
                class="btn btn-ghost btn-xs btn-square"
                rel="external"
                href="/api/media/{encodeURIComponent(file.name)}"
                download={file.name}
                title="Download"
                aria-label="Download {file.name}">
                <PhDownloadSimple />
              </a>
              <button
                class="btn btn-ghost btn-xs btn-square"
                title="Rename"
                aria-label="Rename {file.name}"
                onclick={() => openRename(file.name)}>
                <PhPencilSimpleDuotone />
              </button>
              {#if inUse(file)}
                <!-- Asks below, saying what plays it -->
                <Delete
                  confirm={false}
                  showText={false}
                  dense
                  size="xs"
                  ondelete={() => (confirming = file.name)}
                  aria-label="Delete {file.name}" />
              {:else}
                <Delete
                  showText={false}
                  dense
                  size="xs"
                  ondelete={() => remove(file.name)}
                  aria-label="Delete {file.name}" />
              {/if}
            </div>

            <AudioOverview
              file={file.name}
              class="h-14 w-full"
              onSeconds={(s) => (decodedSeconds[file.name] = s)} />
            <audio
              controls
              preload="none"
              class="h-8 w-full"
              src="/api/media/{encodeURIComponent(file.name)}"
              aria-label="Play {file.name}"></audio>

            <span class="text-sm tabular-nums">
              {[lengthOf(file), prettyBytes(file.bytes)].filter(Boolean).join(" · ")}
            </span>
            <span class="text-base-content/70 text-sm" data-testid="used-by">
              {#if file.sequences.length > 0}
                Plays with {list(file.sequences.map(sequenceName))}.
              {/if}
              {#if file.projects.length > 0}
                On the audio lane of
                {#each file.projects as project, i (project)}
                  {i === 0 ? "" : i === file.projects.length - 1 ? " and " : ", "}<a
                    class="link"
                    href={resolve("/editor/[name]", { name: project })}>
                    {project}
                  </a>{/each}.
              {/if}
              {#if !inUse(file)}
                Nothing plays it.
              {/if}
            </span>

            {#if confirming === file.name}
              <div
                class="alert alert-warning alert-soft alert-vertical items-start text-sm"
                role="alert">
                <PhWarningDuotone class="size-5 shrink-0" />
                <span>
                  {[
                    file.sequences.length > 0 &&
                      `${list(file.sequences.map(sequenceName))} will play without sound`,
                    file.projects.length > 0 &&
                      `${list(file.projects)} will be missing ${file.projects.length === 1 ? "its" : "their"} audio until it's uploaded again`,
                  ]
                    .filter(Boolean)
                    .join(", and ")}.
                </span>
                <div class="flex gap-2">
                  <button class="btn btn-sm" onclick={() => (confirming = undefined)}>
                    Keep it
                  </button>
                  <Delete yes text="Delete anyway" ondelete={() => remove(file.name)} />
                </div>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </Panel>

  {#if mixdowns.length > 0}
    <Panel title="Mixed Down by Baking">
      <p class="text-base-content/70 mb-2 text-sm">
        Each bake mixes a project's audio lane into one file, which its sequences play. Baking
        again replaces it.
      </p>
      <ul class="flex flex-col" data-testid="mixdowns">
        {#each mixdowns as file (file.name)}
          <li class="border-base-300 flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-1">
            <span class="min-w-0 flex-1 basis-40 truncate" title={file.name}>{file.name}</span>
            <span class="text-base-content/70 shrink-0 text-sm">From {file.baked_from}</span>
            <span class="text-base-content/70 shrink-0 text-sm tabular-nums">
              {[lengthOf(file), prettyBytes(file.bytes)].filter(Boolean).join(" · ")}
            </span>
            <audio
              controls
              preload="none"
              class="h-8 w-64 shrink-0"
              src="/api/media/{encodeURIComponent(file.name)}"
              aria-label="Play {file.name}"></audio>
          </li>
        {/each}
      </ul>
    </Panel>
  {/if}
</div>

<FormDialog
  bind:open={renameOpen}
  title="Rename {renaming}"
  saveLabel="Rename"
  canSave={!!newName.trim() && !nameTaken}
  onSave={rename}>
  <label class="input w-full">
    <span class="label">Name</span>
    <input type="text" bind:value={newName} aria-label="New name" />
  </label>
  {#if nameTaken}
    <p class="text-error text-sm">There's already a file called {newName.trim()}.</p>
  {:else}
    <p class="text-base-content/70 text-sm">
      The sequences and projects that play it go on playing it by its new name.
    </p>
  {/if}
</FormDialog>
