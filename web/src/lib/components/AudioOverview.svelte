<!--
  @component
  A whole audio file's waveform, drawn in the text colour once it's scrolled into view.
  Says how long the file is, once it's been decoded.
-->
<script lang="ts">
  import { audioPeaks, SLICES } from "#lib/audioPeaks.js";

  interface Props {
    file: string;
    /** Told how long it is, once it's known */
    onSeconds?: (seconds: number) => void;
    class?: string;
  }
  const { file, onSeconds = () => {}, class: cls = "" }: Props = $props();

  let canvas: HTMLCanvasElement | undefined = $state();
  let width = $state(0);
  let height = $state(0);
  let seen = $state(false);
  let failed = $state(false);

  $effect(() => {
    if (!canvas) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        seen = true;
        observer.disconnect();
      }
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  });

  $effect(() => {
    const el = canvas;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (!el || !seen) return;
    let cancelled = false;
    audioPeaks(file)
      .then(({ peaks, seconds }) => {
        if (cancelled) return;
        onSeconds(seconds);
        el.width = w * devicePixelRatio;
        el.height = h * devicePixelRatio;
        const ctx = el.getContext("2d");
        if (!ctx) return;
        ctx.scale(devicePixelRatio, devicePixelRatio);
        ctx.fillStyle = getComputedStyle(el).color;
        const mid = h / 2;
        for (let x = 0; x < w; x++) {
          const s = Math.min(SLICES - 1, Math.floor((x / w) * SLICES));
          const top = mid - peaks[s * 2 + 1] * mid;
          const bottom = mid - peaks[s * 2] * mid;
          ctx.fillRect(x, top, 1, Math.max(1, bottom - top));
        }
      })
      .catch(() => (failed = true));
    return () => {
      cancelled = true;
    };
  });
</script>

<div class="relative {cls}" bind:clientWidth={width} bind:clientHeight={height}>
  <canvas bind:this={canvas} class="text-primary absolute inset-0 size-full"></canvas>
  {#if failed}
    <span class="absolute inset-0 flex items-center justify-center text-xs opacity-60">
      Can't be read in this browser
    </span>
  {/if}
</div>
