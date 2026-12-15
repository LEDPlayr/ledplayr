<script lang="ts">
  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
  import PhDownloadSimple from "~icons/ph/download-simple";

  import { AnsiUp } from "ansi_up";
  import { onMount, tick } from "svelte";

  import { listLogs } from "#lib/client/index.js";
  import Panel from "#lib/components/Panel.svelte";
  import { LogTail, MAX_LINES } from "#lib/logTail.js";
  import { notify } from "#lib/utils.js";

  let logfiles: string[] = $state([]);
  /** Whether the log is written to files; undefined until known */
  let enabled: boolean | undefined = $state();
  let selectedLogfile: string | undefined = $state();
  /** Each line, as HTML with its colours */
  let html: string[] = $state([]);
  let earlier = $state(false);
  let logDiv: HTMLDivElement | undefined = $state();
  let scrollBottom = $state(true);

  let tail: LogTail | undefined;
  let ansi = new AnsiUp();
  let reading = false;

  const url = (name: string) => `/api/log/${encodeURIComponent(name)}`;

  onMount(() => {
    loadLogfiles();

    // Only what's been added is fetched, and nothing while the tab is hidden
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void readMore();
    }, 1000);
    const shown = () => {
      if (document.visibilityState === "visible") void readMore();
    };
    document.addEventListener("visibilitychange", shown);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", shown);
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

  async function readMore() {
    if (!tail || reading) return;
    const reading_ = tail;
    reading = true;
    try {
      const { added, replaced } = await reading_.more();
      // Another log was chosen meanwhile
      if (reading_ !== tail) return;
      if (replaced) {
        ansi = new AnsiUp();
        html = [];
      }
      if (added.length === 0 && !replaced) return;
      const next = [...html, ...added.map((line) => ansi.ansi_to_html(line))];
      html = next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next;
      earlier = reading_.earlier;

      await tick();
      if (scrollBottom && logDiv) {
        logDiv.scrollTop = logDiv.scrollHeight - logDiv.clientHeight;
      }
    } catch (e) {
      notify(`Couldn't read the log: ${e}`, "error");
    } finally {
      reading = false;
    }
  }

  $effect(() => {
    if (!selectedLogfile) return;
    tail = new LogTail(url(selectedLogfile));
    ansi = new AnsiUp();
    html = [];
    earlier = false;
    scrollBottom = true;
    reading = false;
    void readMore();
  });

  const scrolled = () => {
    if (!logDiv) return;
    scrollBottom = logDiv.scrollTop >= logDiv.scrollHeight - logDiv.clientHeight - 1;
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
        <div class="my-4 flex flex-wrap items-center gap-2">
          <p class="text-base-content/70 grow text-sm">
            {#if earlier}
              The latest lines, as they're written. Earlier ones are in the download.
            {:else}
              The whole log, as it's written.
            {/if}
          </p>
          <a
            class="btn btn-sm"
            rel="external"
            href="/api/log/{encodeURIComponent(selectedLogfile)}"
            download={selectedLogfile}>
            <PhDownloadSimple /> Download the whole log
          </a>
        </div>
        <div
          class="max-h-96 overflow-y-auto rounded-sm border p-4"
          onscroll={scrolled}
          bind:this={logDiv}>
          <pre>{@html html.join("\n")}</pre>
        </div>
      {/if}
    {/if}
  </Panel>
</div>
