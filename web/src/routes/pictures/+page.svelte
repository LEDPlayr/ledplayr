<script lang="ts">
  import type { Picture } from "#lib/client/index.js";

  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
  import PhDownloadSimple from "~icons/ph/download-simple";
  import PhUploadSimple from "~icons/ph/upload-simple";

  import { onMount } from "svelte";

  import { delPicture, listPictures } from "#lib/client/index.js";
  import Delete from "#lib/components/Delete.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import PicturePreview from "#lib/components/PicturePreview.svelte";
  import { forgetPicture } from "#lib/pictureEffect.js";
  import {
    DEFAULT_SIZE,
    fetchOriginal,
    MAX_SIZE,
    pictureName,
    uploadPicture,
  } from "#lib/pictures.js";
  import { notify } from "#lib/utils.js";

  const SIZES = [64, 128, DEFAULT_SIZE, 512, MAX_SIZE];

  let pictures: Picture[] = $state([]);
  let files: File[] = $state([]);
  let input: HTMLInputElement | undefined = $state();
  let size = $state(DEFAULT_SIZE);
  /** What's being converted, and how far through it is */
  let working: { name: string; fraction: number } | undefined = $state();
  /** The size to convert each picture again at */
  let again: Record<string, number> = $state({});

  onMount(load);

  async function load() {
    const { data } = await listPictures();
    pictures = data ?? [];
  }

  const seconds = (picture: Picture) => picture.durations_ms.reduce((a, b) => a + b, 0) / 1000;

  async function convert(name: string, file: File, at: number) {
    working = { name, fraction: 0 };
    try {
      await uploadPicture(name, file, at, (done, of) => {
        working = { name, fraction: done / of };
      });
      forgetPicture(name);
      notify(`Saved ${name}`, "success");
    } catch (e) {
      notify(`Couldn't save ${name}: ${e instanceof Error ? e.message : e}`, "error");
    } finally {
      working = undefined;
    }
  }

  async function upload(event: Event) {
    event.preventDefault();
    for (const file of files) {
      const name = pictureName(file.name);
      if (
        pictures.some((p) => p.name === name) &&
        !confirm(`There's already a picture called ${name}. Replace it?`)
      )
        continue;
      await convert(name, file, size);
    }
    files = [];
    if (input) input.value = "";
    await load();
  }

  async function convertAgain(picture: Picture) {
    const at = again[picture.name] ?? DEFAULT_SIZE;
    try {
      await convert(picture.name, await fetchOriginal(picture), at);
    } catch (e) {
      notify(`${e instanceof Error ? e.message : e}`, "error");
    }
    await load();
  }

  async function remove(picture: Picture) {
    const { error } = await delPicture({ path: { name: picture.name } });
    if (error) notify(`Couldn't delete ${picture.name}: ${error.error}`, "error");
    else forgetPicture(picture.name);
    await load();
  }
</script>

<svelte:head>
  <title>LEDPlayr: Pictures</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Manage Pictures</h1>

  <Panel title="Upload Pictures, GIFs or Videos">
    <form onsubmit={upload} class="flex max-w-xl flex-col gap-3">
      <input
        bind:this={input}
        type="file"
        accept="image/*,video/*"
        multiple
        class="file-input w-full"
        aria-label="Pictures to upload"
        onchange={(e) => (files = [...(e.currentTarget.files ?? [])])} />
      <label class="select w-full">
        <span class="label">Largest side</span>
        <select bind:value={size}>
          {#each SIZES as s (s)}
            <option value={s}>{s} pixels{s === DEFAULT_SIZE ? " (usual)" : ""}</option>
          {/each}
        </select>
      </label>
      <p class="text-base-content/70 text-sm">
        Pictures are made small enough for the lights when they're uploaded, and the original is
        kept too. Videos are taken at up to 25 frames a second.
      </p>
      {#if working}
        <p class="text-sm">Converting {working.name}</p>
        <progress class="progress progress-primary w-full" value={working.fraction} max="1"
        ></progress>
      {:else}
        <button type="submit" class="btn btn-primary w-fit" disabled={files.length === 0}>
          <PhUploadSimple /> Upload
        </button>
      {/if}
    </form>
  </Panel>

  <Panel title="Pictures">
    {#if pictures.length === 0}
      <p class="text-base-content/70">No pictures yet.</p>
    {:else}
      <ul class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {#each pictures as picture (picture.name)}
          <li class="bg-base-200 rounded-box flex gap-3 p-3">
            <PicturePreview {picture} class="size-32 shrink-0" />
            <div class="flex min-w-0 grow flex-col gap-1 text-sm">
              <h3 class="truncate text-base font-semibold">{picture.name}</h3>
              <span>
                {picture.width} × {picture.height}
                {#if picture.durations_ms.length > 1}
                  · {picture.durations_ms.length} frames · {seconds(picture).toFixed(1)} s
                {/if}
              </span>
              <span class="text-base-content/70 truncate">
                From {picture.original_name}, {picture.original_width} × {picture.original_height}
              </span>
              <div class="mt-auto flex flex-wrap items-center gap-1">
                <a
                  class="btn btn-ghost btn-xs"
                  rel="external"
                  href="/api/picture/{encodeURIComponent(picture.name)}/original"
                  download={picture.original_name}
                  aria-label="Download the original of {picture.name}">
                  <PhDownloadSimple /> Original
                </a>
                <div class="join">
                  <select
                    class="select select-xs join-item w-24"
                    aria-label="Size to convert {picture.name} at"
                    bind:value={
                      () => again[picture.name] ?? DEFAULT_SIZE,
                      (v) => (again[picture.name] = v)
                    }>
                    {#each SIZES as s (s)}
                      <option value={s}>{s} px</option>
                    {/each}
                  </select>
                  <button
                    class="btn btn-xs join-item"
                    disabled={!!working}
                    onclick={() => convertAgain(picture)}>
                    <PhArrowsClockwise /> Convert again
                  </button>
                </div>
                <Delete
                  showText={false}
                  callback={() => remove(picture)}
                  aria-label="Delete {picture.name}" />
              </div>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </Panel>
</div>
