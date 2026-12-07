<script lang="ts">
  import { decodeAudio } from "#lib/audioDecode.js";

  /**
   * Renders a static min/max-peak waveform for the visible (trimmed) slice
   * of an audio clip into a canvas sized to its on-screen box. Purely
   * visual - trimming/moving the clip is handled by the parent Timeline's
   * drag/resize logic on the wrapping element, not by this component.
   */
  interface Props {
    file: string;
    sourceOffsetSeconds: number;
    lengthFrames: number;
    stepTimeMs: number;
    widthPx: number;
    heightPx: number;
  }
  const { file, sourceOffsetSeconds, lengthFrames, stepTimeMs, widthPx, heightPx }: Props =
    $props();

  let canvasEl: HTMLCanvasElement | undefined = $state();

  $effect(() => {
    const w = Math.max(1, Math.round(widthPx));
    const h = Math.max(1, Math.round(heightPx));
    const el = canvasEl;
    if (!el) return;

    el.width = w;
    el.height = h;

    let cancelled = false;
    decodeAudio(file)
      .then(({ channelData, sampleRate }) => {
        if (cancelled) return;
        const ctx = el.getContext("2d");
        if (!ctx) return;

        const startSample = Math.max(0, Math.floor(sourceOffsetSeconds * sampleRate));
        const durationSeconds = (lengthFrames * stepTimeMs) / 1000;
        const endSample = Math.min(
          channelData.length,
          Math.floor(startSample + durationSeconds * sampleRate),
        );
        const totalSamples = Math.max(1, endSample - startSample);
        const samplesPerPx = Math.max(1, totalSamples / w);

        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = "rgba(255, 255, 255, 0.85)";

        const mid = h / 2;
        for (let x = 0; x < w; x++) {
          const start = startSample + Math.floor(x * samplesPerPx);
          const end = Math.min(endSample, Math.ceil(start + samplesPerPx));
          let min = 0;
          let max = 0;
          for (let i = start; i < end; i++) {
            const v = channelData[i];
            if (v < min) min = v;
            if (v > max) max = v;
          }
          const yTop = mid - max * mid;
          const yBottom = mid - min * mid;
          ctx.fillRect(x, yTop, 1, Math.max(1, yBottom - yTop));
        }
      })
      .catch(() => {
        // Leave the canvas blank on decode failure - the clip block's file
        // name/label (rendered by the parent) is still informative on its
        // own without a waveform.
      });

    return () => {
      cancelled = true;
    };
  });
</script>

<canvas bind:this={canvasEl} class="pointer-events-none absolute inset-0 size-full"></canvas>
