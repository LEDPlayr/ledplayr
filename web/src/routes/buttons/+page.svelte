<script lang="ts">
  import type { Button, ButtonSettings, PressKind, Receiver } from "#lib/client/index.js";

  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
  import PhCopyDuotone from "~icons/ph/copy-duotone";
  import PhKeyDuotone from "~icons/ph/key-duotone";
  import PhPencilSimpleDuotone from "~icons/ph/pencil-simple-duotone";
  import PhPlayDuotone from "~icons/ph/play-duotone";
  import PhPlusCircleDuotone from "~icons/ph/plus-circle-duotone";

  import { onMount } from "svelte";

  import { ask } from "#lib/ask.svelte.js";
  import {
    ago,
    choiceOf,
    choose,
    describe,
    newSettings,
    PRESS_KINDS,
    PROTOCOL_URL,
    quiet,
    settingsOf,
  } from "#lib/buttons.js";
  import {
    delButton,
    listButtons,
    listPlaylists,
    listReceivers,
    listSequences,
    newButton,
    newButtonKey,
    tryPress,
    updateButton,
  } from "#lib/client/index.js";
  import Empty from "#lib/components/Empty.svelte";
  import FormDialog from "#lib/components/FormDialog.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import { notify } from "#lib/utils.js";

  /** How often the page asks how the buttons are */
  const REFRESH_MS = 5000;

  let buttons: Button[] = $state([]);
  let receivers: Receiver[] = $state([]);
  let playlists: string[] = $state([]);
  let sequences: string[] = $state([]);
  /** Unix seconds, for how long ago buttons were heard from */
  let now = $state(Date.now() / 1000);

  /** What's in the dialog, and the button it is, once it's been added */
  let editing: ButtonSettings = $state(newSettings(null));
  let editingButton: Button | undefined = $state();
  let dialogOpen = $state(false);

  onMount(() => {
    void Promise.all([refresh(), loadShows()]);
    const asking = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(asking);
  });

  async function refresh() {
    const [b, r] = await Promise.all([listButtons(), listReceivers()]);
    if (b.data) buttons = b.data;
    if (r.data) receivers = r.data;
    now = Date.now() / 1000;
    if (b.error) notify(`${b.error.error}`, "error");
  }

  async function loadShows() {
    const [p, s] = await Promise.all([listPlaylists(), listSequences()]);
    playlists = (p.data ?? []).map((playlist) => playlist.name);
    sequences = (s.data ?? []).map((sequence) => sequence.name);
  }

  /** The buttons in each group: each receiver in the config, HTTP, then any receivers
   * buttons were added to that aren't in the config any more */
  const groups = $derived.by(() => {
    const named = new Set(receivers.map((r) => r.name));
    const gone = [
      ...new Set(
        buttons.map((b) => b.receiver).filter((r): r is string => !!r && !named.has(r)),
      ),
    ];
    return [
      ...receivers.map((r) => ({ receiver: r.name as string | null, info: r, gone: false })),
      { receiver: null, info: undefined, gone: false },
      ...gone.map((r) => ({ receiver: r as string | null, info: undefined, gone: true })),
    ].map((g) => ({
      ...g,
      buttons: buttons.filter((b) => (b.receiver ?? null) === g.receiver),
    }));
  });

  const nameOf = (b: { id: number; name: string }) => b.name || `Button ${b.id}`;
  const whereOf = (receiver: string | null | undefined) => receiver ?? "HTTP";

  function add(receiver: string | null) {
    editing = newSettings(receiver);
    editingButton = undefined;
    dialogOpen = true;
  }

  function edit(button: Button) {
    editing = settingsOf(button);
    editingButton = button;
    dialogOpen = true;
  }

  async function save() {
    if (!editingButton) {
      // Added, and kept open so its ID and key can be copied
      const { data, error } = await newButton({ body: settingsOf(editing) });
      if (error || !data) {
        notify(`${error?.error ?? "The button wasn't added"}`, "error");
        return false;
      }
      editingButton = data;
      notify(`Added ${nameOf(data)}. Put its ID and key into its firmware.`, "success");
      await refresh();
      return false;
    }
    const { data, error } = await updateButton({
      path: { button: editingButton.id },
      body: settingsOf(editing),
    });
    if (error || !data) {
      notify(`${error?.error ?? "The button wasn't saved"}`, "error");
      return false;
    }
    notify(`Saved ${nameOf(data)}`, "success");
    await refresh();
    return true;
  }

  async function remove() {
    if (!editingButton) return;
    const { error } = await delButton({ path: { button: editingButton.id } });
    if (error) notify(`${error.error}`, "error");
    await refresh();
  }

  async function replaceKey() {
    if (!editingButton) return;
    const yes = await ask({
      message: `Give ${nameOf(editingButton)} a new key?`,
      detail: "The old one stops working at once.",
      yes: "New key",
    });
    if (!yes || !editingButton) return;
    const { data, error } = await newButtonKey({ path: { button: editingButton.id } });
    if (error || !data) {
      notify(`${error?.error ?? "The key wasn't replaced"}`, "error");
      return;
    }
    editingButton = data;
    notify("It has a new key. Put it into its firmware.", "success");
    await refresh();
  }

  async function tryIt(kind: PressKind) {
    if (!editingButton) return;
    // What's chosen in the dialog is what's tried, so save it first
    const saved = await updateButton({
      path: { button: editingButton.id },
      body: settingsOf(editing),
    });
    if (saved.error) {
      notify(`${saved.error.error}`, "error");
      return;
    }
    const { data, error } = await tryPress({
      path: { button: editingButton.id },
      body: { kind },
    });
    if (error) notify(`${error.error}`, "error");
    else if (!data?.done) notify("It has nothing to do.", "info");
    await refresh();
  }

  /** Copies text, falling back to selecting it, as browsers only allow copying on HTTPS */
  async function copy(text: string, input: HTMLInputElement | undefined) {
    try {
      await navigator.clipboard.writeText(text);
      notify("Copied", "success");
    } catch {
      input?.select();
      notify("Selected: copy it with Ctrl+C", "info");
    }
  }

  let keyInput: HTMLInputElement | undefined = $state();
  /** The id and key as they'd go into a message, for the firmware */
  const forFirmware = $derived(
    editingButton ? `"button":${editingButton.id},"key":"${editingButton.key}"` : "",
  );
</script>

<svelte:head>
  <title>LEDPlayr: Buttons</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <div class="flex items-center gap-2">
    <h1 class="grow text-2xl">Buttons</h1>
    <button class="btn btn-sm btn-square" onclick={refresh} aria-label="Refresh">
      <PhArrowsClockwise />
    </button>
  </div>
  <p class="text-sm opacity-70">
    Buttons are heard through a receiver on a serial port, set up in the config file, or over
    HTTP. Add one here to give it an ID and key for its firmware. How they talk to LEDPlayr is
    in the <a class="link" href={PROTOCOL_URL} target="_blank" rel="external">
      button protocol
    </a>.
  </p>

  {#each groups as group (group.receiver ?? "")}
    <Panel title={group.receiver === null ? "HTTP" : `Receiver: ${group.receiver}`}>
      {#snippet headerRight()}
        <div class="flex items-center gap-2">
          {#if group.info}
            <span
              class={["badge badge-sm", group.info.open ? "badge-success" : "badge-error"]}
              title={group.info.device}>
              {group.info.open ? "Open" : "Not open"}
            </span>
          {:else if group.gone}
            <span class="badge badge-sm badge-warning">Not in the config</span>
          {/if}
          {#if !group.gone}
            <button
              class="btn btn-primary btn-sm"
              onclick={() => add(group.receiver)}
              aria-label="Add a button to {whereOf(group.receiver)}">
              <PhPlusCircleDuotone /> Add button
            </button>
          {/if}
        </div>
      {/snippet}

      {#if group.gone}
        <p class="mb-2 text-sm">
          This receiver isn't in the config any more, so these buttons are refused. Move them to
          another, or add it back to the config.
        </p>
      {:else if group.info && !group.info.open}
        <p class="mb-2 text-sm">
          {group.info.device} isn't open. LEDPlayr keeps trying, so check it's plugged in.
        </p>
      {/if}

      {#if group.buttons.length > 0}
        <table class="table">
          <thead class="hidden sm:table-header-group">
            <tr>
              <th>Button</th>
              <th>Does</th>
              <th>Battery</th>
              <th>Heard</th>
              <th></th>
            </tr>
          </thead>
          <tbody class="grid grid-cols-1 gap-2 sm:table-row-group">
            {#each group.buttons as row (row.id)}
              <tr
                class="hover:bg-base-300 card mb-4 flex flex-col border sm:table-row sm:border-none"
                data-testid="button-row">
                <td class="flex flex-row sm:table-cell">
                  <span class="grow font-semibold sm:hidden">Button:</span>
                  <span>
                    {nameOf(row)}
                    <span class="text-xs opacity-60">#{row.id}</span>
                    {#if row.error}
                      <span class="badge badge-sm badge-error ml-1">{row.error}</span>
                    {/if}
                  </span>
                </td>
                <td class="flex flex-row sm:table-cell">
                  <span class="grow font-semibold sm:hidden">Does:</span>
                  <span class="text-sm">
                    {#each PRESS_KINDS as { kind, label } (kind)}
                      {#if kind === "short" || row[`${kind}_action`] !== "no_action"}
                        <span class="block">{label}: {describe(row, kind)}</span>
                      {/if}
                    {/each}
                  </span>
                </td>
                <td class="flex flex-row tabular-nums sm:table-cell">
                  <span class="grow font-semibold sm:hidden">Battery:</span>
                  {#if row.battery === null || row.battery === undefined}
                    –
                  {:else}
                    <span class={{ "text-error": row.battery < 20 }}>
                      {Math.round(row.battery)}%
                    </span>
                  {/if}
                </td>
                <td class="flex flex-row sm:table-cell">
                  <span class="grow font-semibold sm:hidden">Heard:</span>
                  <span class={{ "text-warning": quiet(row, now) }}>
                    {ago(row.last_heard, now)}
                  </span>
                </td>
                <td class="sm:table-cell sm:w-16">
                  <button
                    onclick={() => edit(row)}
                    class="btn btn-sm w-full sm:w-auto"
                    aria-label="Edit {nameOf(row)}">
                    <PhPencilSimpleDuotone /> <span class="sm:hidden">Edit</span>
                  </button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      {:else if !group.gone}
        <Empty>No buttons yet. Press Add button to make one.</Empty>
      {/if}
    </Panel>
  {/each}
</div>

<FormDialog
  bind:open={dialogOpen}
  title={editingButton ? `Edit ${nameOf(editingButton)}` : "Add Button"}
  saveLabel={editingButton ? "Save" : "Add"}
  onSave={save}
  onDelete={editingButton ? remove : undefined}>
  {#if editingButton}
    <div class="bg-base-200 rounded-box flex flex-col gap-2 p-3">
      <p class="text-sm">
        Button <strong>{editingButton.id}</strong>. Put its ID and key into its firmware.
      </p>
      <div class="join w-full">
        <label class="input join-item w-full">
          <span class="label">Key</span>
          <input
            bind:this={keyInput}
            type="text"
            readonly
            class="font-mono"
            value={editingButton.key}
            aria-label="Key"
            onfocus={(e) => e.currentTarget.select()} />
        </label>
        <button
          type="button"
          class="btn join-item"
          onclick={() => copy(forFirmware, keyInput)}
          title="Copy its ID and key, as they go in a message">
          <PhCopyDuotone /> Copy
        </button>
      </div>
      <button type="button" class="btn btn-sm btn-outline w-fit" onclick={replaceKey}>
        <PhKeyDuotone /> New key
      </button>
    </div>
  {/if}

  <label class="input w-full">
    <span class="label">Name</span>
    <input type="text" bind:value={editing.name} placeholder="Front gate" />
  </label>

  <label class="select w-full">
    <span class="label">Heard through</span>
    <select
      value={editing.receiver ?? ""}
      onchange={(e) => (editing.receiver = e.currentTarget.value || null)}
      aria-label="Heard through">
      {#each receivers as r (r.name)}
        <option value={r.name}>Receiver: {r.name}</option>
      {/each}
      <option value="">HTTP</option>
      {#if editing.receiver && !receivers.some((r) => r.name === editing.receiver)}
        <option value={editing.receiver}>
          Receiver: {editing.receiver} (not in the config)
        </option>
      {/if}
    </select>
  </label>

  {#each PRESS_KINDS as { kind, label } (kind)}
    <div class="flex items-center gap-2">
      <label class="select grow">
        <span class="label w-28">{label}</span>
        <select
          value={choiceOf(editing, kind)}
          onchange={(e) => choose(editing, kind, e.currentTarget.value)}
          aria-label={label}>
          <option value="">Does nothing</option>
          <option value="schedule">Goes back to the schedule</option>
          <option value="stop">Stops</option>
          {#if choiceOf(editing, kind).includes(":") && ![...playlists.map((p) => `playlist:${p}`), ...sequences.map((s) => `sequence:${s}`)].includes(choiceOf(editing, kind))}
            <option value={choiceOf(editing, kind)}>
              {describe(editing, kind)} (not here)
            </option>
          {/if}
          {#if playlists.length > 0}
            <optgroup label="Plays a playlist">
              {#each playlists as p (p)}
                <option value="playlist:{p}">{p}</option>
              {/each}
            </optgroup>
          {/if}
          {#if sequences.length > 0}
            <optgroup label="Plays a sequence">
              {#each sequences as s (s)}
                <option value="sequence:{s}">{s}</option>
              {/each}
            </optgroup>
          {/if}
        </select>
      </label>
      {#if editingButton}
        <button
          type="button"
          class="btn btn-secondary btn-square"
          onclick={() => tryIt(kind)}
          title="Try it: saves, then does what a {label.toLowerCase()} does"
          aria-label="Try a {label.toLowerCase()}">
          <PhPlayDuotone />
        </button>
      {/if}
    </div>
  {/each}
</FormDialog>
