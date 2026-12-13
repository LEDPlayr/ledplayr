<script lang="ts">
  import type { Picture } from "#lib/client/index.js";

  import { onDestroy } from "svelte";

  import { frameAtTime, loadFrames } from "#lib/pictures.js";

  /** A picture's frames, playing on a loop, enlarged with square pixels */
  interface Props {
    picture: Picture;
    class?: string;
  }
  const { picture, class: cls = "" }: Props = $props();

  let canvas: HTMLCanvasElement | undefined = $state();
  let frames: ImageData[] = $state([]);
  let failed = $state(false);
  let handle = 0;

  $effect(() => {
    const current = picture;
    frames = [];
    failed = false;
    loadFrames(current)
      .then((loaded) => {
        if (current === picture) frames = loaded;
      })
      .catch(() => (failed = true));
  });

  $effect(() => {
    const context = canvas?.getContext("2d");
    if (!context || frames.length === 0) return;
    const start = performance.now();
    let shown = -1;
    const draw = (now: number) => {
      const frame = frameAtTime(picture, now - start);
      if (frame !== shown && frames[frame]) {
        context.putImageData(frames[frame], 0, 0);
        shown = frame;
      }
      if (frames.length > 1) handle = requestAnimationFrame(draw);
    };
    handle = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(handle);
  });

  onDestroy(() => cancelAnimationFrame(handle));
</script>

{#if failed}
  <div class="text-error text-sm {cls}">Couldn't show {picture.name}</div>
{:else}
  <canvas
    bind:this={canvas}
    width={picture.width}
    height={picture.height}
    class="bg-base-300 aspect-auto object-contain {cls}"
    style="image-rendering: pixelated"
    aria-label={picture.name}></canvas>
{/if}
