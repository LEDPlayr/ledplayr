<script lang="ts">
  import type { Picture } from "#lib/client/index.js";

  import PhUploadSimple from "~icons/ph/upload-simple";

  import { onMount } from "svelte";

  import { ask } from "#lib/ask.svelte.js";
  import { listPictures } from "#lib/client/index.js";
  import PicturePreview from "#lib/components/PicturePreview.svelte";
  import { forgetPicture } from "#lib/pictureEffect.js";
  import { pictureName, uploadPicture } from "#lib/pictures.js";
  import { notify } from "#lib/utils.js";

  /** Choose one of the pictures, or upload a new one */
  interface Props {
    label: string;
    /** The picture's name, or empty for none */
    value: string;
  }
  let { label, value = $bindable() }: Props = $props();

  let pictures: Picture[] = $state([]);
  let input: HTMLInputElement | undefined = $state();
  /** How far through converting an upload is */
  let working: number | undefined = $state();
  const chosen = $derived(pictures.find((p) => p.name === value));

  onMount(load);

  async function load() {
    const { data } = await listPictures();
    pictures = data ?? [];
  }

  async function upload() {
    const file = input?.files?.[0];
    if (!file) return;
    const name = pictureName(file.name);
    if (
      pictures.some((p) => p.name === name) &&
      !(await ask({
        message: `There's already a picture called ${name}. Replace it?`,
        yes: "Replace it",
      }))
    )
      return;
    working = 0;
    try {
      await uploadPicture(name, file, undefined, (done, of) => (working = done / of));
      forgetPicture(name);
      await load();
      value = name;
    } catch (e) {
      notify(`Couldn't save ${name}: ${e instanceof Error ? e.message : e}`, "error");
    } finally {
      working = undefined;
      if (input) input.value = "";
    }
  }
</script>

<div class="flex items-center gap-2">
  {#if chosen}
    <PicturePreview picture={chosen} class="size-12 shrink-0" />
  {/if}
  <label class="select select-sm grow">
    <span class="label">{label}</span>
    <select bind:value>
      <option value="">Choose a picture</option>
      {#each pictures as picture (picture.name)}
        <option value={picture.name}>{picture.name}</option>
      {/each}
      {#if value && !chosen && pictures.length > 0}
        <option {value}>{value} (missing)</option>
      {/if}
    </select>
  </label>
  <label class="btn btn-sm" class:btn-disabled={working !== undefined}>
    {#if working === undefined}
      <PhUploadSimple /> Upload
    {:else}
      {Math.round(working * 100)}%
    {/if}
    <input
      bind:this={input}
      type="file"
      class="hidden"
      accept="image/*,video/*"
      onchange={upload} />
  </label>
</div>
