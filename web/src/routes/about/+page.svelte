<script>
  import PhGithubLogoBold from "~icons/ph/github-logo-bold";

  import { sysInfo } from "#lib/stores.js";
  import { asset, resolve } from "$app/paths";
</script>

<svelte:head>
  <title>LEDPlayr: About</title>
</svelte:head>

<div class="hero min-h-screen">
  <div class="hero-content text-center">
    <div class="max-w-md">
      <img class="m-auto my-4" src={asset("logo.png")} alt="LEDplayr Logo" />
      <h1 class="text-5xl font-bold">LEDPlayr</h1>
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 py-6 text-left">
        <dt class="font-semibold">Version</dt>
        <dd>{$sysInfo?.version ?? "Unknown"}</dd>
        <dt class="font-semibold">Operating system</dt>
        <dd>{$sysInfo?.os ?? "Unknown"}</dd>
        <dt class="font-semibold">Linux kernel</dt>
        <dd>{$sysInfo?.kernel ?? "Unknown"}</dd>
      </dl>
      <a class="btn" href={resolve("/release-notes")}>Release Notes</a>
      <a
        class="btn btn-primary"
        rel="external"
        target="_blank"
        href="https://github.com/LEDPlayr/ledplayr">
        <PhGithubLogoBold /> View on Github
      </a>
    </div>
  </div>
</div>
