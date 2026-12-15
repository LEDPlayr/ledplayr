<script lang="ts">
  import type { Picture } from "#lib/client/index.js";

  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
  import PhDownloadSimple from "~icons/ph/download-simple";
  import PhUploadSimple from "~icons/ph/upload-simple";
  import PhWarningDuotone from "~icons/ph/warning-duotone";

  import { onMount } from "svelte";

  import { ask } from "#lib/ask.svelte.js";
  import { delPicture, listPictures, picturesUsed } from "#lib/client/index.js";
  import Delete from "#lib/components/Delete.svelte";
  import Empty from "#lib/components/Empty.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import PicturePreview from "#lib/components/PicturePreview.svelte";
  import { commonName, faceOf, frameShape, MOUTH_SHAPES } from "#lib/faces.js";
  import { forgetPicture } from "#lib/pictureEffect.js";
  import {
    DEFAULT_SIZE,
    fetchOriginal,
    MAX_SIZE,
    pictureName,
    uploadPicture,
  } from "#lib/pictures.js";
  import { notify } from "#lib/utils.js";
  import { resolve } from "$app/paths";

  const SIZES = [64, 128, DEFAULT_SIZE, 512, MAX_SIZE];

  let pictures: Picture[] = $state([]);
  let files: File[] = $state([]);
  let input: HTMLInputElement | undefined = $state();
  let size = $state(DEFAULT_SIZE);
  /** What's being converted, and how far through it is */
  let working: { name: string; fraction: number } | undefined = $state();
  /** The size to convert each picture again at */
  let again: Record<string, number> = $state({});
  /** Whether several images are put together as one picture, a frame each */
  let together = $state(false);
  let togetherName = $state("");

  const canPutTogether = $derived(
    files.length > 1 && files.every((f) => f.type.startsWith("image/")),
  );

  function choose(chosen: File[]) {
    files = chosen;
    // Images named for mouth shapes are a face, so they go together
    together = chosen.some((f) => frameShape(f.name.replace(/\.[^.]*$/, "")) !== undefined);
    togetherName = pictureName(commonName(chosen.map((f) => f.name)) || "picture");
  }

  onMount(load);

  /** The projects that show each picture */
  let usedBy: Record<string, string[]> = $state({});
  /** The picture whose deletion is waiting to be confirmed, as projects show it */
  let confirming: string | undefined = $state();

  async function load() {
    const [{ data }, { data: used }] = await Promise.all([listPictures(), picturesUsed()]);
    pictures = data ?? [];
    usedBy = used ?? {};
  }

  const projectsOf = (picture: Picture) => usedBy[picture.name] ?? [];
  const list = (names: string[]) =>
    names.length <= 1
      ? names.join("")
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

  const seconds = (picture: Picture) => picture.durations_ms.reduce((a, b) => a + b, 0) / 1000;

  async function convert(name: string, file: File | File[], at: number) {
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

  /** Whether to go ahead with a picture called `name`, asking first if there's one already */
  const replacing = async (name: string) =>
    !pictures.some((p) => p.name === name) ||
    (await ask({
      message: `There's already a picture called ${name}. Replace it?`,
      yes: "Replace it",
    }));

  async function upload(event: Event) {
    event.preventDefault();
    if (canPutTogether && together) {
      const name = pictureName(togetherName);
      if (await replacing(name)) await convert(name, files, size);
      files = [];
      if (input) input.value = "";
      await load();
      return;
    }
    for (const file of files) {
      const name = pictureName(file.name);
      if (!(await replacing(name))) continue;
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
    confirming = undefined;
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
  <h1 class="text-2xl">Pictures</h1>

  <Panel title="Upload Pictures, GIFs or Videos">
    <form onsubmit={upload} class="flex max-w-xl flex-col gap-3">
      <input
        bind:this={input}
        type="file"
        accept="image/*,video/*"
        multiple
        class="file-input w-full"
        aria-label="Pictures to upload"
        onchange={(e) => choose([...(e.currentTarget.files ?? [])])} />
      {#if canPutTogether}
        <label class="label">
          <input type="checkbox" class="checkbox checkbox-sm" bind:checked={together} />
          Put them together as one picture, a frame each, such as a face
        </label>
        {#if together}
          <label class="input w-full">
            <span class="label">Name</span>
            <input type="text" bind:value={togetherName} aria-label="Name of the picture" />
          </label>
        {/if}
      {/if}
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
        <button
          type="submit"
          class="btn btn-primary btn-sm w-fit"
          disabled={files.length === 0}>
          <PhUploadSimple /> Upload
        </button>
      {/if}
    </form>
  </Panel>

  <Panel title="Pictures">
    {#if pictures.length === 0}
      <Empty>No pictures yet. Choose some files above and press Upload.</Empty>
    {:else}
      <ul class="grid grid-cols-1 gap-4 @3xl:grid-cols-2 @7xl:grid-cols-3">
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
                {#if picture.frame_names}
                  From {picture.frame_names.length} images, {picture.original_width} × {picture.original_height}
                {:else}
                  From {picture.original_name}, {picture.original_width} × {picture.original_height}
                {/if}
              </span>
              <span class="text-base-content/70" data-testid="used-by">
                {#if projectsOf(picture).length > 0}
                  Shown in
                  {#each projectsOf(picture) as project, i (project)}
                    {i === 0 ? "" : i === projectsOf(picture).length - 1 ? " and " : ", "}<a
                      class="link"
                      href={resolve("/editor/[name]", { name: project })}>
                      {project}
                    </a>{/each}.
                {:else}
                  No project shows it.
                {/if}
              </span>
              {#if faceOf(picture)}
                {@const face = faceOf(picture)!}
                {@const closed = Object.keys(face.closed).length > 0}
                <span>
                  A face{closed ? ", with eyes open and closed" : ""}{face.missing.length > 0
                    ? `, missing ${face.missing.join(", ")}`
                    : ""}
                </span>
                <span class="flex flex-wrap gap-1" aria-label="Mouth shapes of {picture.name}">
                  {#each MOUTH_SHAPES as shape (shape)}
                    <span
                      class={[
                        "badge badge-xs",
                        face.missing.includes(shape)
                          ? "badge-ghost line-through"
                          : "badge-primary",
                      ]}
                      title={face.missing.includes(shape) ? `No ${shape}` : shape}>
                      {shape}
                    </span>
                  {/each}
                </span>
              {/if}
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
                {#if projectsOf(picture).length > 0}
                  <!-- Asks below, saying which projects use it -->
                  <Delete
                    confirm={false}
                    showText={false}
                    size="xs"
                    ondelete={() => (confirming = picture.name)}
                    aria-label="Delete {picture.name}" />
                {:else}
                  <Delete
                    showText={false}
                    size="xs"
                    ondelete={() => remove(picture)}
                    aria-label="Delete {picture.name}" />
                {/if}
              </div>
              {#if confirming === picture.name}
                <div
                  class="alert alert-warning alert-soft alert-vertical items-start text-sm"
                  role="alert">
                  <PhWarningDuotone class="size-5 shrink-0" />
                  <span>
                    {list(projectsOf(picture))} will show nothing where it was, until a picture called
                    {picture.name} is uploaded again.
                  </span>
                  <div class="flex gap-2">
                    <button class="btn btn-sm" onclick={() => (confirming = undefined)}>
                      Keep it
                    </button>
                    <Delete yes text="Delete anyway" ondelete={() => remove(picture)} />
                  </div>
                </div>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </Panel>
</div>
