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
      <div class="py-6">
        <p>{$sysInfo?.version ?? "Version Unknown"}</p>
        <p>{$sysInfo?.os ?? "OS Unknown"}</p>
        <p>{$sysInfo?.kernel ?? "Kernel Unknown"}</p>
      </div>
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
