<script lang="ts">
  import polyfill from "@oddbird/css-anchor-positioning/fn";
  import { onMount } from "svelte";

  import Navbar from "#lib/components/Navbar.svelte";
  import Notifications from "#lib/components/Notifications.svelte";
  import Sidebar from "#lib/components/Sidebar.svelte";
  import { darkMode, sysInfo } from "#lib/stores.js";
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/state";

  import "../app.css";

  import { getSystem } from "#lib/client/index.js";
  import { updateStatus } from "#lib/utils.js";

  let { children } = $props();
  let drawer = $state(false);
  let prefersDarkMode = $state(false);

  afterNavigate(() => {
    drawer = false;
  });

  onMount(() => {
    if (!("anchorName" in document.documentElement.style)) {
      polyfill();
    }

    // Watch for change of user preferences
    if (window.matchMedia) {
      const wm = window.matchMedia("(prefers-color-scheme: dark)");
      prefersDarkMode = wm.matches;
      wm.onchange = (v) => {
        prefersDarkMode = v.matches;
      };
    }

    // Watch for other tabs changing the local storage
    const updateDarkMode = (ev: StorageEvent) => {
      if (ev.key == "darkMode") {
        $darkMode = JSON.parse(ev.newValue || "null");
      }
    };
    window.addEventListener("storage", updateDarkMode);

    return () => {
      window.removeEventListener("storage", updateDarkMode);
    };
  });

  onMount(() => {
    const intvl = setInterval(update, 5000);
    update();
    return () => {
      clearInterval(intvl);
    };
  });

  const update = async () => {
    await updateStatus();

    try {
      $sysInfo = (await getSystem()).data;
    } catch (_err) {
      $sysInfo = undefined;
    }
  };

  $effect(() => {
    let theme: string;

    if ($darkMode === null) {
      theme = prefersDarkMode ? "dark" : "light";
    } else {
      theme = $darkMode ? "dark" : "light";
    }

    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("darkMode", JSON.stringify($darkMode));
  });
</script>

<!-- Pop-outs fill their own window, without the menu -->
{#if page.route.id?.endsWith("/popout")}
  {@render children()}
{:else}
  <div class="drawer lg:drawer-open">
    <input id="drawer" type="checkbox" bind:checked={drawer} class="drawer-toggle" />

    <div class="drawer-content flex flex-col">
      <Navbar />

      {@render children()}
    </div>

    <div class="drawer-side">
      <label for="drawer" aria-label="close sidebar" class="drawer-overlay"></label>

      <Sidebar />
    </div>
  </div>
{/if}

<Notifications />
