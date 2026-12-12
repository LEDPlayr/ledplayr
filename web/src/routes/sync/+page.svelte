<script lang="ts">
  import type { Comparison } from "#lib/client/index.js";

  import PhArrowsLeftRightDuotone from "~icons/ph/arrows-left-right-duotone";
  import PhCheckCircleDuotone from "~icons/ph/check-circle-duotone";

  import { onMount } from "svelte";

  import { compare } from "#lib/client/index.js";
  import Panel from "#lib/components/Panel.svelte";
  import { countOf, describeDifference, groupByKind, itemName, remember } from "#lib/sync.js";

  const STORAGE_KEY = "ledplayr.sync.addresses";

  let address = $state("");
  let remembered: string[] = $state([]);
  let comparing = $state(false);
  let error = $state("");
  let comparison: Comparison | undefined = $state.raw();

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

  async function run(to = address) {
    address = to.trim();
    if (!address || comparing) return;
    comparing = true;
    error = "";
    comparison = undefined;
    try {
      const { data, error: e } = await compare({ query: { with: address } });
      if (data) {
        comparison = data;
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
</script>

<svelte:head>
  <title>LEDPlayr: Sync</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Sync</h1>

  <Panel title="Compare with another LEDPlayr">
    <p class="mb-3 text-sm">
      See what's different between this LEDPlayr and another, such as the one in the house and
      the one on your laptop. Nothing is changed on either.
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
          {#each groups.filter((g) => g.differences.length > 0) as group (group.kind)}
            <div data-testid="sync-group" data-kind={group.kind}>
              {#if group.kind !== "layout"}
                <h3 class="text-base-content/60 mb-1 text-sm font-semibold">{group.name}</h3>
              {/if}
              <ul class="flex flex-col gap-1">
                {#each group.differences as item (item.name)}
                  <li
                    class="flex flex-wrap items-center gap-x-3 gap-y-1"
                    data-testid="sync-difference"
                    data-difference={item.difference}>
                    <span class="font-semibold">{itemName(item)}</span>
                    <span
                      class={[
                        "badge badge-soft h-auto",
                        item.difference === "different" ? "badge-warning" : "badge-info",
                      ]}>
                      {describeDifference(item, there)}
                    </span>
                  </li>
                {/each}
              </ul>
            </div>
          {/each}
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
