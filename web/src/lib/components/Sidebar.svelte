<script lang="ts">
  import ArrowSquareOut from "~icons/ph/arrow-square-out";

  import { asset, resolve } from "$app/paths";
  import Stats from "./Stats.svelte";
  import Theme from "./Theme.svelte";
</script>

<div class="flex max-h-full min-h-full flex-col">
  <div class="bg-base-200 text-base-content w-80 p-4 text-center">
    <a href={resolve("/")}>
      <img src={asset("logo.png")} alt="LEDplayr Logo" class="m-auto w-32 md:w-64" />
    </a>
  </div>
  <ul class="menu bg-base-200 text-base-content w-80 grow flex-nowrap overflow-auto p-4">
    <!-- Each group in the order things are set up, so it doubles as a guide -->
    <li>
      <h2 class="menu-title">Show</h2>
      <ul>
        <li><a href={resolve("/")}>Dashboard</a></li>
        <li><a href={resolve("/sequences")}>Sequences</a></li>
        <li><a href={resolve("/playlists")}>Playlists</a></li>
        <li><a href={resolve("/schedules")}>Schedules</a></li>
      </ul>
    </li>
    <li>
      <h2 class="menu-title">Create</h2>
      <ul>
        <li><a href={resolve("/editor")}>Sequence Editor</a></li>
        <li><a href={resolve("/pictures")}>Pictures</a></li>
        <li><a href={resolve("/audio")}>Audio</a></li>
      </ul>
    </li>
    <li>
      <h2 class="menu-title">House</h2>
      <ul>
        <li><a href={resolve("/layout")}>Layout & Groups</a></li>
        <li><a href={resolve("/submodels")}>Submodels</a></li>
        <li><a href={resolve("/controllers")}>Controllers</a></li>
        <li><a href={resolve("/display")}>Test Lights</a></li>
      </ul>
    </li>
    <li>
      <h2 class="menu-title">System</h2>
      <ul>
        <li><a href={resolve("/buttons")}>Buttons</a></li>
        <li><a href={resolve("/config")}>Settings</a></li>
        <li><a href={resolve("/sync")}>Sync</a></li>
        <li><a href={resolve("/logs")}>Logs</a></li>
        <li><a href={resolve("/about")}>About</a></li>
        <li><a href={resolve("/release-notes")}>Release Notes</a></li>
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
        <li>
          <a rel="external" target="_blank" href="/rapidoc">
            API docs
            <ArrowSquareOut class="opacity-60" aria-label="Opens in a new tab" />
          </a>
        </li>
      </ul>
    </li>
  </ul>

  <div class="bg-base-300 text-center">
    <Theme />
  </div>

  <footer class="footer bg-base-300 px-10 py-2 md:py-5">
    <Stats />
  </footer>
</div>
