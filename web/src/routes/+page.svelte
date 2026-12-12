<script lang="ts">
  import type { NowPlaying } from "#lib/client/index.js";

  import PhPlayDuotone from "~icons/ph/play-duotone";
  import PhStopDuotone from "~icons/ph/stop-duotone";

  import { onMount } from "svelte";

  import { getNowPlaying, startScheduler, stop } from "#lib/client/index.js";
  import Panel from "#lib/components/Panel.svelte";
  import {
    describeNow,
    describeShow,
    describeWhen,
    elapsedSince,
    formatDuration,
    sequenceName,
    timeOf,
  } from "#lib/nowPlaying.js";
  import { notify, updateStatus } from "#lib/utils.js";

  /** How often to ask the player what it's doing */
  const REFRESH_MS = 2000;

  let now: NowPlaying | undefined = $state();
  /** When `now` arrived, on this page's clock */
  let receivedAt = $state(0);
  /** This page's clock, moved on a few times a second for the progress bar */
  let clock = $state(0);
  let busy = $state(false);

  const described = $derived(now ? describeNow(now) : undefined);
  const elapsed = $derived(now ? elapsedSince(now, clock - receivedAt) : undefined);

  async function refresh() {
    const { data } = await getNowPlaying();
    if (data) {
      now = data;
      receivedAt = performance.now();
      clock = receivedAt;
    }
  }

  onMount(() => {
    void refresh();
    const asking = setInterval(refresh, REFRESH_MS);
    const ticking = setInterval(() => (clock = performance.now()), 250);
    return () => {
      clearInterval(asking);
      clearInterval(ticking);
    };
  });

  async function act(action: () => Promise<{ error?: { error?: string } | unknown }>) {
    busy = true;
    try {
      const { error } = await action();
      if (error) notify(`${(error as { error?: string }).error ?? error}`, "error");
      await Promise.all([refresh(), updateStatus()]);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head>
  <title>LEDPlayr: Home</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Home</h1>

  <div class="grid gap-4 lg:grid-cols-2">
    <Panel title="Now Playing">
      {#if !now || !described}
        <p class="opacity-60">Asking the player…</p>
      {:else}
        <div class="flex flex-col gap-3">
          <div>
            <p class="text-xl font-semibold" data-testid="now-headline">{described.headline}</p>
            {#each described.details as detail (detail)}
              <p class="text-sm opacity-70">{detail}</p>
            {/each}
          </div>

          {#if elapsed !== undefined && now.duration_ms}
            <div class="flex flex-col gap-1">
              <progress
                class="progress progress-primary w-full"
                value={elapsed}
                max={now.duration_ms}
                aria-label="How far through the sequence"></progress>
              <div class="flex justify-between text-sm tabular-nums opacity-70">
                <span>{formatDuration(elapsed)}</span>
                <span>−{formatDuration(now.duration_ms - elapsed)}</span>
              </div>
            </div>
          {/if}

          <div class="flex flex-wrap gap-2">
            {#if now.status !== "stopped"}
              <button class="btn btn-sm" disabled={busy} onclick={() => act(() => stop())}>
                <PhStopDuotone /> Stop
              </button>
            {/if}
            {#if now.status !== "scheduler"}
              <button
                class="btn btn-primary btn-sm"
                disabled={busy}
                onclick={() => act(() => startScheduler())}>
                <PhPlayDuotone /> Start Scheduler
              </button>
            {/if}
          </div>
        </div>
      {/if}
    </Panel>

    <Panel title="Up Next">
      {#if now}
        <div class="flex flex-col gap-3">
          {#if now.next_sequence}
            <p data-testid="next-sequence">
              <span class="opacity-70">Next:</span>
              <span class="font-semibold">{sequenceName(now.next_sequence)}</span>
            </p>
          {/if}

          {#if now.upcoming.length > 0}
            {@const [next, ...later] = now.upcoming}
            <div data-testid="next-show">
              <p>
                <span class="opacity-70">Next show:</span>
                <span class="font-semibold">{describeWhen(next.start, now.today)}</span>
              </p>
              <p class="text-sm opacity-70">
                {describeShow(next)} until {timeOf(next.end)}
              </p>
            </div>
            {#if later.length > 0}
              <div>
                <p class="text-sm opacity-70">Then the same day:</p>
                <ul class="text-sm">
                  {#each later as show (show.schedule + show.start)}
                    <li class="tabular-nums">
                      {timeOf(show.start)}–{timeOf(show.end)}
                      {describeShow(show)}
                    </li>
                  {/each}
                </ul>
              </div>
            {/if}
          {:else}
            <p class="opacity-70" data-testid="next-show">No more shows are scheduled.</p>
          {/if}
        </div>
      {/if}
    </Panel>
  </div>
</div>
