<script lang="ts">
  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";

  import { AnsiUp } from "ansi_up";
  import { onMount, tick } from "svelte";

  import { getLog, listLogs } from "#lib/client/index.js";
  import Panel from "#lib/components/Panel.svelte";
  import { notify } from "#lib/utils.js";

  let logfiles: string[] = $state([]);
  /** Whether the log is written to files; undefined until known */
  let enabled: boolean | undefined = $state();
  let selectedLogfile: string | undefined = $state();
  let log = $state("");
  let lastRefresh = $state("");
  let logDiv: HTMLDivElement | undefined = $state();
  let scrollBottom = $state(true);

  onMount(() => {
    loadLogfiles();

    const invtl = setInterval(() => {
      loadLog();
    }, 1000);

    return () => {
      clearInterval(invtl);
    };
  });

  const loadLogfiles = async () => {
    const { data, error } = await listLogs();
    logfiles = data?.files ?? [];
    enabled = data?.enabled;
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  const loadLog = async () => {
    if (!selectedLogfile) return;

    const { data, error } = await getLog({ path: { name: selectedLogfile } });

    const text = data || "";
    const ansi = new AnsiUp();
    log = ansi.ansi_to_html(text);
    lastRefresh = new Date().toISOString();

    if (error) {
      notify(`${error.error}`, "error");
    }

    await tick();

    if (scrollBottom && logDiv) {
      logDiv.scrollTop = logDiv.scrollHeight - logDiv.clientHeight;
    }
  };

  $effect(() => {
    if (selectedLogfile) {
      loadLog();
    }
  });

  const scrolled = () => {
    if (!logDiv) return;
    scrollBottom = logDiv.scrollTop === logDiv.scrollHeight - logDiv.clientHeight;
  };
</script>

<svelte:head>
  <title>LEDPlayr: Logs</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Logs</h1>

  <Panel title="Server Logs">
    {#if enabled === false}
      <div role="alert" class="alert alert-info alert-soft">
        The log isn't written to files, so there's nothing to show here. Add a [log] section to
        the config to turn it on, or read it where LEDPlayr's output goes, such as journalctl.
      </div>
    {:else}
      <div class="join w-full max-w-xl">
        <label class="select w-full">
          <span class="label">Log file</span>

          <select bind:value={selectedLogfile} class="join-item grow">
            {#each logfiles as lf (lf)}
              <option>{lf}</option>
            {/each}
          </select>
        </label>

        <button class="btn btn-square join-item" onclick={loadLogfiles} aria-label="Refresh">
          <PhArrowsClockwise />
        </button>
      </div>

      {#if selectedLogfile}
        <p class="my-4">Refreshed at: {lastRefresh}</p>
        <div
          class="max-h-96 overflow-y-auto rounded-sm border p-4"
          onscroll={scrolled}
          bind:this={logDiv}>
          <pre>{@html log}</pre>
        </div>
      {/if}
    {/if}
  </Panel>
</div>
