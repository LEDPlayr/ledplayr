<script lang="ts">
  import type { Compared, Comparison, CopyFailure } from "#lib/client/index.js";
  import type { Direction } from "#lib/sync.js";

  import PhArrowLeftBold from "~icons/ph/arrow-left-bold";
  import PhArrowRightBold from "~icons/ph/arrow-right-bold";
  import PhArrowsLeftRightDuotone from "~icons/ph/arrows-left-right-duotone";
  import PhCheckCircleDuotone from "~icons/ph/check-circle-duotone";
  import PhCopyDuotone from "~icons/ph/copy-duotone";

  import { onMount } from "svelte";

  import { compare, copy } from "#lib/client/index.js";
  import FormDialog from "#lib/components/FormDialog.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import {
    canCopy,
    canGo,
    choosable,
    chosenState,
    countOf,
    describeDifference,
    groupByKind,
    itemName,
    keyOf,
    kindName,
    layoutMatters,
    leftOutAtFirst,
    neededFor,
    planCopy,
    remember,
    toggleAll,
  } from "#lib/sync.js";
  import { notify } from "#lib/utils.js";

  const STORAGE_KEY = "ledplayr.sync.addresses";

  let address = $state("");
  let remembered: string[] = $state([]);
  let comparing = $state(false);
  let error = $state("");
  let comparison: Comparison | undefined = $state.raw();
  /** The address as it was typed for the comparison that's shown */
  let comparedWith = $state("");
  /** Things chosen to copy, by key */
  let chosen: string[] = $state([]);

  let copyOpen = $state(false);
  let copyDirection: Direction = $state("push");
  let copyItems: Compared[] = $state.raw([]);
  /** What they need, and the ones of those that were left out */
  let needed: Compared[] = $state.raw([]);
  let leftOut: string[] = $state([]);
  let failures: CopyFailure[] = $state.raw([]);

  onMount(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
      if (Array.isArray(saved)) remembered = saved.filter((a) => typeof a === "string");
    } catch {
      // Nothing worth remembering
    }
    address = remembered[0] ?? "";
  });

  const groups = $derived(comparison ? groupByKind(comparison.items) : []);
  const differences = $derived(groups.reduce((n, g) => n + g.differences.length, 0));
  const same = $derived(groups.filter((g) => g.same > 0));

  const allKeys = $derived(choosable(comparison?.items ?? []));
  const chosenItems = $derived(
    comparison?.items.filter((i) => chosen.includes(keyOf(i))) ?? [],
  );
  const asked = $derived(planCopy(copyItems, copyDirection));
  const withNeeded = $derived([
    ...asked.going,
    ...needed.filter((n) => !leftOut.includes(keyOf(n))),
  ]);
  const plan = $derived(planCopy(withNeeded, copyDirection));

  async function run(to = address) {
    address = to.trim();
    if (!address || comparing) return;
    comparing = true;
    error = "";
    comparison = undefined;
    chosen = [];
    try {
      const { data, error: e } = await compare({ query: { with: address } });
      if (data) {
        comparison = data;
        comparedWith = address;
        remembered = remember(remembered, address);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(remembered));
      } else {
        error = (e as { error?: string } | undefined)?.error ?? "Couldn't compare";
      }
    } catch (e) {
      error = `Couldn't compare: ${e}`;
    } finally {
      comparing = false;
    }
  }

  function startCopy(direction: Direction, items: Compared[]) {
    copyDirection = direction;
    copyItems = items;
    needed = neededFor(planCopy(items, direction).going, comparison?.items ?? [], direction);
    leftOut = leftOutAtFirst(needed);
    failures = [];
    copyOpen = true;
  }

  async function doCopy(): Promise<boolean> {
    const { data, error: e } = await copy({
      body: {
        with: comparedWith,
        direction: copyDirection,
        items: plan.going.map(({ kind, name }) => ({ kind, name })),
      },
    });
    if (!data) {
      failures = [];
      notify((e as { error?: string } | undefined)?.error ?? "Couldn't copy", "error", 8000);
      return false;
    }
    failures = data.failed;
    if (data.copied.length > 0) {
      notify(
        `${copyDirection === "push" ? "Pushed" : "Pulled"} ${data.copied.length === 1 ? "1 thing" : `${data.copied.length} things`}`,
        "success",
      );
    }
    // Keep the address in the box as it was compared
    const typed = address;
    await run(comparedWith);
    address = typed;
    return data.failed.length === 0;
  }
</script>

{#snippet chooseAll(keys: string[], label: string, labelClass: string)}
  {@const state = chosenState(chosen, keys)}
  <label class="flex w-fit items-center gap-2">
    <input
      type="checkbox"
      class="checkbox checkbox-sm"
      aria-label={label === "Choose all" ? label : `Choose all ${label}`}
      checked={state === "all"}
      indeterminate={state === "some"}
      onchange={() => (chosen = toggleAll(chosen, keys))} />
    <span class={labelClass}>{label}</span>
  </label>
{/snippet}

{#snippet byKind(items: Compared[])}
  <div class="flex flex-col gap-1 pl-2">
    {#each groupByKind(items) as group (group.kind)}
      <div data-testid="plan-kind" data-kind={group.kind}>
        {#if group.kind !== "layout"}
          <p class="text-base-content/60 text-xs font-semibold uppercase">{group.name}</p>
        {/if}
        <ul class="list-inside list-disc">
          {#each group.differences as item (keyOf(item))}<li>{itemName(item)}</li>{/each}
        </ul>
      </div>
    {/each}
  </div>
{/snippet}

<svelte:head>
  <title>LEDPlayr: Sync</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Sync</h1>

  <Panel title="Compare with another LEDPlayr">
    <p class="mb-3 text-sm">
      See what's different between this LEDPlayr and another, such as the one in the house and
      the one on your laptop, and copy things either way. Nothing is changed until you choose to
      copy it.
    </p>
    <form
      class="flex flex-wrap items-end gap-2"
      onsubmit={(e) => {
        e.preventDefault();
        run();
      }}>
      <label class="floating-label">
        <span>The other LEDPlayr's address</span>
        <input
          class="input w-72 max-w-full"
          list="sync-addresses"
          placeholder="Address, like 192.168.1.20"
          autocomplete="off"
          bind:value={address} />
      </label>
      <datalist id="sync-addresses">
        {#each remembered as a (a)}
          <option value={a}></option>
        {/each}
      </datalist>
      <button class="btn btn-primary" type="submit" disabled={!address.trim() || comparing}>
        {#if comparing}
          <span class="loading loading-spinner loading-sm"></span> Comparing
        {:else}
          <PhArrowsLeftRightDuotone /> Compare
        {/if}
      </button>
    </form>
    {#if remembered.length > 0}
      <div class="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span class="text-base-content/60">Used before:</span>
        {#each remembered as a (a)}
          <button
            class="btn btn-ghost btn-xs"
            type="button"
            disabled={comparing}
            onclick={() => run(a)}>
            {a}
          </button>
        {/each}
      </div>
    {/if}
    <p class="text-base-content/60 mt-3 text-xs">
      Without a port, LEDPlayr's own, 3000, is used. The first comparison reads every file on
      both, so it can take a while.
    </p>
  </Panel>

  {#if error}
    <div role="alert" class="alert alert-error" data-testid="sync-error">{error}</div>
  {/if}

  {#if comparison}
    {@const there = comparison.address}
    {#if differences === 0}
      <div role="status" class="alert alert-success" data-testid="sync-summary">
        <PhCheckCircleDuotone />
        Everything's the same as on {there}.
      </div>
    {:else}
      <div role="status" class="alert" data-testid="sync-summary">
        {differences === 1 ? "1 thing is" : `${differences} things are`} different from {there}.
      </div>
    {/if}

    {#if differences > 0}
      <Panel title="Different">
        <div class="flex flex-col gap-4">
          {#if allKeys.length > 0}
            {@render chooseAll(allKeys, "Choose all", "font-semibold")}
          {/if}
          {#each groups.filter((g) => g.differences.length > 0) as group (group.kind)}
            {@const keys = choosable(group.differences)}
            <div data-testid="sync-group" data-kind={group.kind}>
              {#if group.kind !== "layout"}
                {#if keys.length > 0}
                  {@render chooseAll(
                    keys,
                    group.name,
                    "text-base-content/60 mb-1 text-sm font-semibold",
                  )}
                {:else}
                  <h3 class="text-base-content/60 mb-1 text-sm font-semibold">{group.name}</h3>
                {/if}
              {/if}
              <ul class="flex flex-col gap-1">
                {#each group.differences as item (item.name)}
                  <li
                    class="flex flex-wrap items-center gap-x-3 gap-y-1"
                    data-testid="sync-difference"
                    data-difference={item.difference}>
                    <label class="flex items-center gap-2">
                      <input
                        type="checkbox"
                        class="checkbox checkbox-sm"
                        aria-label="Choose {itemName(item)}"
                        disabled={!canCopy(item)}
                        bind:group={chosen}
                        value={keyOf(item)} />
                      <span class="font-semibold">{itemName(item)}</span>
                    </label>
                    <span
                      class={[
                        "badge badge-soft h-auto",
                        item.difference === "different" ? "badge-warning" : "badge-info",
                      ]}>
                      {describeDifference(item, there)}
                    </span>
                    {#if canCopy(item)}
                      <span class="flex gap-1 sm:ml-auto">
                        {#if canGo(item, "push")}
                          <button
                            class="btn btn-xs"
                            type="button"
                            aria-label="Push {itemName(item)}"
                            onclick={() => startCopy("push", [item])}>
                            Push <PhArrowRightBold />
                          </button>
                        {/if}
                        {#if canGo(item, "pull")}
                          <button
                            class="btn btn-xs"
                            type="button"
                            aria-label="Pull {itemName(item)}"
                            onclick={() => startCopy("pull", [item])}>
                            <PhArrowLeftBold /> Pull
                          </button>
                        {/if}
                      </span>
                    {:else}
                      <span class="text-base-content/50 text-xs sm:ml-auto">
                        Buttons are added when they connect, so it can't be copied
                      </span>
                    {/if}
                  </li>
                {/each}
              </ul>
            </div>
          {/each}
          {#if chosenItems.length > 0}
            {@const pushing = planCopy(chosenItems, "push").going.length}
            {@const pulling = planCopy(chosenItems, "pull").going.length}
            <div class="border-base-300 flex flex-wrap gap-2 border-t pt-3">
              <button
                class="btn btn-primary btn-sm"
                type="button"
                disabled={pushing === 0}
                onclick={() => startCopy("push", chosenItems)}>
                Push {pushing} chosen <PhArrowRightBold />
              </button>
              <button
                class="btn btn-primary btn-sm"
                type="button"
                disabled={pulling === 0}
                onclick={() => startCopy("pull", chosenItems)}>
                <PhArrowLeftBold /> Pull {pulling} chosen
              </button>
            </div>
          {/if}
        </div>
      </Panel>
    {/if}

    {#if same.length > 0}
      <Panel title="The same on both">
        <p class="text-sm" data-testid="sync-same">
          {same.map((g) => countOf(g.kind, g.same)).join(", ")}
        </p>
      </Panel>
    {/if}
  {/if}
</div>

{#if comparedWith}
  {@const there = comparison?.address ?? comparedWith}
  <FormDialog
    bind:open={copyOpen}
    title={copyDirection === "push" ? `Push to ${there}` : `Pull from ${there}`}
    canSave={plan.going.length > 0}
    saveLabel={copyDirection === "push" ? "Push" : "Pull"}
    saveIcon={PhCopyDuotone}
    onSave={doCopy}>
    <div class="flex flex-col gap-3 text-sm" data-testid="copy-plan">
      {#if needed.length > 0}
        <div data-testid="copy-needed">
          <p class="font-semibold">{asked.going.length === 1 ? "It uses" : "They use"}</p>
          <p class="text-base-content/70 mb-1">
            {copyDirection === "push"
              ? `${there} doesn't have these`
              : "This LEDPlayr doesn't have these"}, or has them differently. Copy them too?
          </p>
          {#each needed as item (keyOf(item))}
            <label class="flex items-center gap-2">
              <input
                type="checkbox"
                class="checkbox checkbox-sm"
                checked={!leftOut.includes(keyOf(item))}
                onchange={(e) => {
                  const key = keyOf(item);
                  leftOut = e.currentTarget.checked
                    ? leftOut.filter((k) => k !== key)
                    : [...leftOut, key];
                }} />
              {itemName(item)}
              <span class="badge badge-ghost badge-sm">{kindName(item.kind)}</span>
              <span class="text-base-content/60 text-xs">
                {describeDifference(item, there)}
              </span>
            </label>
          {/each}
        </div>
      {/if}
      {#if plan.replaces.length > 0}
        <div>
          <p class="font-semibold">
            {copyDirection === "push" ? `Replaces on ${there}` : "Replaces here"}
          </p>
          {@render byKind(plan.replaces)}
        </div>
      {/if}
      {#if plan.adds.length > 0}
        <div>
          <p class="font-semibold">
            {copyDirection === "push" ? `Adds to ${there}` : "Adds here"}
          </p>
          {@render byKind(plan.adds)}
        </div>
      {/if}
      {#if plan.going.some((i) => i.kind === "layout")}
        <p class="text-base-content/70">
          The layout is copied whole. Sequences baked for the old one will show as out of date.
        </p>
      {/if}
      {#if layoutMatters(plan.going, comparison?.items ?? [])}
        <p role="alert" class="alert alert-warning alert-soft" data-testid="layout-warning">
          The layouts are different. A project's layers may target models that aren't on the
          other side. A sequence brings its own channel map, so it still plays as it was baked,
          but it'll show as out of date.
        </p>
      {/if}
      {#if failures.length > 0}
        <div role="alert" class="alert alert-error" data-testid="copy-failures">
          <ul>
            {#each failures as f (keyOf(f))}<li><b>{f.name}</b>: {f.error}</li>{/each}
          </ul>
        </div>
      {/if}
    </div>
  </FormDialog>
{/if}
