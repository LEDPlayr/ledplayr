<script lang="ts">
  import PhGithubLogoDuotone from "~icons/ph/github-logo-duotone";

  import Markdown from "#lib/components/Markdown.svelte";
  import { isRunning, RELEASE_NOTES, releases, REPOSITORY } from "#lib/releaseNotes.js";
  import { sysInfo } from "#lib/stores.js";

  const all = releases(RELEASE_NOTES);
</script>

<svelte:head>
  <title>LEDPlayr: Release Notes</title>
</svelte:head>

<div class="flex flex-col gap-4 p-4">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div>
      <h1 class="text-2xl">Release Notes</h1>
      {#if $sysInfo?.version}
        <p class="text-sm opacity-70">This LEDPlayr is {$sysInfo.version}.</p>
      {/if}
    </div>
    <a
      class="btn btn-sm"
      rel="external"
      target="_blank"
      href={`${REPOSITORY}/release_notes.md`}>
      <PhGithubLogoDuotone /> On GitHub
    </a>
  </div>

  <div class="grid grid-cols-1 gap-4 @7xl:grid-cols-[10rem_1fr]">
    <nav class="hidden @7xl:block" aria-label="Releases">
      <ul class="menu menu-sm sticky top-4 w-full gap-1 p-0">
        {#each all as release (release.id)}
          <li>
            <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
            <a href={`#${release.id}`}>
              {release.version}
              {#if isRunning(release, $sysInfo?.version)}
                <span class="badge badge-success badge-xs">Running</span>
              {/if}
            </a>
          </li>
        {/each}
      </ul>
    </nav>

    <div class="flex max-w-4xl min-w-0 flex-col gap-4">
      {#each all as release (release.id)}
        <article
          id={release.id}
          class="border-base-300 bg-base-100 scroll-mt-4 rounded-xl border p-4 @3xl:p-6">
          <header class="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 class="text-2xl font-bold">{release.version}</h2>
            {#if release.date}
              <span class="text-sm opacity-60">{release.date}</span>
            {/if}
            {#if release.draft}
              <span class="badge badge-warning badge-sm">Draft</span>
            {/if}
            {#if isRunning(release, $sysInfo?.version)}
              <span class="badge badge-success badge-sm">Running</span>
            {/if}
          </header>
          <Markdown blocks={release.blocks} base={REPOSITORY} />
        </article>
      {/each}
    </div>
  </div>
</div>
