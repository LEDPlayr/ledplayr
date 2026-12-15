<script lang="ts">
  import type { NowPlaying, Problem } from "#lib/client/index.js";

  import PhCheckCircleDuotone from "~icons/ph/check-circle-duotone";
  import PhPlayDuotone from "~icons/ph/play-duotone";
  import PhStopDuotone from "~icons/ph/stop-duotone";
  import PhWarningDuotone from "~icons/ph/warning-duotone";

  import { onMount } from "svelte";

  import { done } from "#lib/api.js";
  import { getAttention, getNowPlaying, startScheduler, stop } from "#lib/client/index.js";
  import Panel from "#lib/components/Panel.svelte";
  import PlayChooser from "#lib/components/PlayChooser.svelte";
  import {
    describeNow,
    describeShow,
    describeWhen,
    elapsedSince,
    formatDuration,
    sequenceName,
    timeOf,
  } from "#lib/nowPlaying.js";
  import { updateStatus } from "#lib/utils.js";
  import { resolve } from "$app/paths";

  /** How often to ask the player what it's doing */
  const REFRESH_MS = 2000;
  /** How often to check for problems, which change less often and take more working out */
  const CHECK_MS = 15_000;

  let now: NowPlaying | undefined = $state();
  /** When `now` arrived, on this page's clock */
  let receivedAt = $state(0);
  /** This page's clock, moved on a few times a second for the progress bar */
  let clock = $state(0);
  let busy = $state(false);
  let problems: Problem[] | undefined = $state();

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

  /** A page's name, from its link, like `Controllers` from `/controllers` */
  /** Pages whose name in the menu isn't their address's */
  const PAGE_NAMES: Record<string, string> = {
    "/layout": "Layout & Groups",
    "/editor": "Sequence Editor",
  };
  const pageName = (link: string) =>
    PAGE_NAMES[link] ?? link.charAt(1).toUpperCase() + link.slice(2);

  async function check() {
    const { data } = await getAttention();
    if (data) problems = data;
  }

  onMount(() => {
    void refresh();
    void check();
    const asking = setInterval(refresh, REFRESH_MS);
    const checking = setInterval(check, CHECK_MS);
    const ticking = setInterval(() => (clock = performance.now()), 250);
    return () => {
      clearInterval(asking);
      clearInterval(checking);
      clearInterval(ticking);
    };
  });

  /** Does `action`, then reads what changed. `what` finishes "Couldn't …" */
  async function act(what: string, action: () => Promise<{ error?: unknown }>) {
    busy = true;
    try {
      done(await action(), what);
      await Promise.all([refresh(), check(), updateStatus()]);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head>
  <title>LEDPlayr: Dashboard</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Dashboard</h1>

  <div class="grid gap-4 @5xl:grid-cols-2">
    <div class="@5xl:col-span-2">
      <Panel title="Needs Attention">
        {#if !problems}
          <p class="opacity-60">Checking…</p>
        {:else if problems.length === 0}
          <p class="flex items-center gap-2" data-testid="all-well">
            <PhCheckCircleDuotone class="text-success" /> Nothing needs attention.
          </p>
        {:else}
          <ul class="flex flex-col gap-2">
            {#each problems as problem (problem.kind + problem.message)}
              <li
                class="flex flex-wrap items-center gap-x-3 gap-y-1"
                data-testid="problem"
                data-kind={problem.kind}>
                <span class="flex items-start gap-2">
                  <PhWarningDuotone class="text-warning mt-1 shrink-0" />
                  {problem.message}
                </span>
                {#if problem.kind === "scheduler_stopped"}
                  <button
                    class="btn btn-secondary btn-xs"
                    disabled={busy}
                    onclick={() => act("start the scheduler", () => startScheduler())}>
                    <PhPlayDuotone /> Start the scheduler
                  </button>
                {:else if problem.link}
                  <a class="link text-sm" href={resolve(problem.link as "/")}>
                    Go to {pageName(problem.link)}
                  </a>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </Panel>
    </div>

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
              <button
                class="btn btn-secondary btn-sm"
                disabled={busy}
                onclick={() => act("stop", () => stop())}>
                <PhStopDuotone /> Stop
              </button>
            {/if}
            {#if now.status !== "scheduler"}
              <button
                class="btn btn-secondary btn-sm"
                disabled={busy}
                onclick={() => act("start the scheduler", () => startScheduler())}>
                <PhPlayDuotone /> Start the scheduler
              </button>
            {/if}
          </div>

          <PlayChooser
            onplay={async () => {
              await Promise.all([refresh(), check()]);
            }} />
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
