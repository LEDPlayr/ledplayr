<script lang="ts">
  import type { EffectDefinition } from "#lib/effects.js";

  import PhCaretDown from "~icons/ph/caret-down";

  import { tick } from "svelte";

  import {
    DIMENSION_LABELS,
    DIMENSIONS,
    dimensionsOf,
    findEffect,
    searchEffects,
  } from "#lib/effects.js";

  /** Choose an effect from a list that can be searched by typing */
  interface Props {
    /** The chosen effect's ID */
    value: string | undefined;
    onPick: (effect: EffectDefinition) => void;
  }
  const { value, onPick }: Props = $props();

  const uid = $props.id();
  const chosen = $derived(value ? findEffect(value) : undefined);

  // Open from the start when nothing has been chosen yet
  // svelte-ignore state_referenced_locally
  let open = $state(value === undefined);
  let search = $state("");
  let active = $state(0);
  const groups = $derived(searchEffects(search));
  const listed = $derived(groups.flatMap((g) => g.effects));

  let input: HTMLInputElement | undefined = $state();
  let list: HTMLElement | undefined = $state();

  const optionId = (effect: EffectDefinition) => `${uid}-${effect.id}`;

  function show() {
    open = true;
    search = "";
    active = Math.max(
      0,
      listed.findIndex((e) => e.id === value),
    );
  }

  function pick(effect: EffectDefinition) {
    onPick(effect);
    open = false;
  }

  function moveTo(index: number) {
    active = Math.max(0, Math.min(listed.length - 1, index));
    const effect = listed[active];
    if (effect)
      list
        ?.querySelector(`#${CSS.escape(optionId(effect))}`)
        ?.scrollIntoView({ block: "nearest" });
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") moveTo(active + 1);
    else if (e.key === "ArrowUp") moveTo(active - 1);
    else if (e.key === "Home") moveTo(0);
    else if (e.key === "End") moveTo(listed.length - 1);
    else if (e.key === "Enter" && listed[active]) pick(listed[active]);
    // Close the list, not the dialog it's in
    else if (e.key === "Escape" && chosen) open = false;
    else return;
    e.preventDefault();
  }

  // Effects that only work on each light by themselves don't offer the others
  const shown = (effect: EffectDefinition) => {
    const dimensions = dimensionsOf(effect);
    if (dimensions.length === 1 && dimensions[0] === "any") return ["any" as const];
    return DIMENSIONS.filter((d) => d !== "any" || dimensions.includes(d));
  };
</script>

{#if open}
  <div class="flex flex-col gap-1">
    <label class="input input-sm w-full">
      <span class="label">Effect</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        bind:this={input}
        type="search"
        role="combobox"
        placeholder="Type to search"
        aria-expanded="true"
        aria-controls="{uid}-list"
        aria-autocomplete="list"
        aria-activedescendant={listed[active] ? optionId(listed[active]) : undefined}
        autocomplete="off"
        autofocus
        bind:value={search}
        oninput={() => (active = 0)}
        {onkeydown} />
    </label>

    <div
      bind:this={list}
      id="{uid}-list"
      role="listbox"
      aria-label="Effects"
      class="border-base-300 max-h-72 overflow-y-auto rounded-sm border">
      {#each groups as { group, effects } (group)}
        <div role="group" aria-labelledby="{uid}-{group}">
          <div
            id="{uid}-{group}"
            class="bg-base-200 px-2 py-0.5 text-xs font-semibold tracking-wide uppercase opacity-70">
            {group}
          </div>
          {#each effects as effect (effect.id)}
            {@const index = listed.indexOf(effect)}
            {@const dimensions = dimensionsOf(effect)}
            <!-- Chosen from the keyboard through the search box -->
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <div
              id={optionId(effect)}
              role="option"
              tabindex="-1"
              aria-selected={index === active}
              class="flex cursor-pointer items-center gap-2 px-3 py-1 text-sm"
              class:bg-primary={index === active}
              class:text-primary-content={index === active}
              onmousemove={() => (active = index)}
              onclick={() => pick(effect)}>
              <span class="grow">{effect.name}</span>
              {#each shown(effect) as d (d)}
                <span
                  class="w-8 rounded-sm text-center text-xs {dimensions.includes(d)
                    ? 'border'
                    : 'opacity-30'}">
                  {DIMENSION_LABELS[d]}
                </span>
              {/each}
            </div>
          {/each}
        </div>
      {:else}
        <p class="px-3 py-2 text-sm opacity-70">No effect matches "{search}".</p>
      {/each}
    </div>
  </div>
{:else}
  <button
    class="input input-sm w-full cursor-pointer"
    aria-haspopup="listbox"
    onclick={async () => {
      show();
      // The search box is only there once the list is open
      await tick();
      input?.focus();
    }}>
    <span class="label">Effect</span>
    <span class="grow text-left">{chosen?.name ?? "Choose an effect"}</span>
    <PhCaretDown class="opacity-60" />
  </button>
{/if}
