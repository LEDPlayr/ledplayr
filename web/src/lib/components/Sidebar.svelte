<script lang="ts">
  import ArrowSquareOut from "~icons/ph/arrow-square-out";

  import { dev } from "$app/env";
  import { asset, resolve } from "$app/paths";
  import { page } from "$app/state";
  import Stats from "./Stats.svelte";
  import Theme from "./Theme.svelte";

  // Each group in the order things are set up, so it doubles as a guide
  const GROUPS = [
    {
      title: "Show",
      links: [
        { route: "/", label: "Dashboard" },
        { route: "/sequences", label: "Sequences" },
        { route: "/playlists", label: "Playlists" },
        { route: "/schedules", label: "Schedules" },
      ],
    },
    {
      title: "Create",
      links: [
        { route: "/editor", label: "Sequence Editor" },
        { route: "/pictures", label: "Pictures" },
        { route: "/audio", label: "Audio" },
      ],
    },
    {
      title: "House",
      links: [
        { route: "/layout", label: "Layout & Groups" },
        { route: "/submodels", label: "Submodels" },
        { route: "/controllers", label: "Controllers" },
        { route: "/display", label: "Test Lights" },
      ],
    },
    {
      title: "System",
      links: [
        { route: "/buttons", label: "Buttons" },
        { route: "/config", label: "Settings" },
        { route: "/sync", label: "Sync" },
        { route: "/logs", label: "Logs" },
        { route: "/release-notes", label: "Release Notes" },
      ],
    },
  ] as const;

  // Only in a dev build, for people changing LEDPlayr
  const DEVELOPER = {
    title: "Developer",
    links: [{ route: "/styleguide", label: "Style Guide" }],
  } as const;
  const groups = dev ? [...GROUPS, DEVELOPER] : GROUPS;

  /** Whether `href` is the page that's open, or the section it's in, such as a project
   * open in the Sequence Editor. The Dashboard is only its own page. */
  function isCurrent(route: string): boolean {
    const path = page.url.pathname;
    const href = resolve(route as "/");
    if (route === "/") return path === href;
    return path === href || path.startsWith(`${href}/`);
  }
</script>

<div class="flex max-h-full min-h-full flex-col">
  <div class="bg-base-200 text-base-content w-80 p-4 text-center">
    <a href={resolve("/")}>
      <img src={asset("logo.png")} alt="LEDPlayr logo" class="m-auto w-32 md:w-64" />
    </a>
  </div>
  <ul class="menu bg-base-200 text-base-content w-80 grow flex-nowrap gap-1 overflow-auto p-4">
    {#each groups as group (group.title)}
      <li>
        <h2 class="menu-title">{group.title}</h2>
        <ul class="flex flex-col gap-1">
          {#each group.links as link (link.route)}
            {@const current = isCurrent(link.route)}
            <li>
              <a
                href={resolve(link.route)}
                class:menu-active={current}
                aria-current={current ? "page" : undefined}>
                {link.label}
              </a>
            </li>
          {/each}
          {#if group.title === "System"}
            <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
            <li>
              <a rel="external" target="_blank" href="/rapidoc">
                API Docs
                <ArrowSquareOut class="opacity-60" aria-label="Opens in a new tab" />
              </a>
            </li>
          {/if}
        </ul>
      </li>
    {/each}
  </ul>

  <div class="bg-base-300 text-center">
    <Theme />
  </div>

  <footer class="footer bg-base-300 px-10 py-2 md:py-5">
    <Stats />
  </footer>
</div>
