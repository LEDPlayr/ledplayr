<script lang="ts" generics="T extends string | boolean">
  import { tick } from "svelte";

  /** A choice between a few named options */
  interface Props {
    label: string;
    value: T;
    options: { value: T; name: string }[];
    onChange: (value: T) => void;
  }
  const { label, value, options, onChange }: Props = $props();

  let select: HTMLSelectElement | undefined = $state();
  const index = $derived(options.findIndex((o) => o.value === value));

  async function change(chosen: number) {
    onChange(options[chosen].value);
    await tick();
    // The user may have been asked, and said no
    if (select) select.selectedIndex = index;
  }
</script>

<label class="select select-sm w-full">
  <span class="label">{label}</span>
  <select bind:this={select} aria-label={label} bind:value={() => index, change}>
    {#each options as option, i (option.value)}
      <option value={i}>{option.name}</option>
    {/each}
  </select>
</label>
