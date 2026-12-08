<script lang="ts" generics="T extends string | boolean">
  /** A choice between a few named options */
  interface Props {
    label: string;
    value: T;
    options: { value: T; name: string }[];
    onChange: (value: T) => void;
  }
  const { label, value, options, onChange }: Props = $props();

  function change(select: HTMLSelectElement) {
    onChange(options[select.selectedIndex].value);
    // The user may have been asked, and said no
    select.selectedIndex = options.findIndex((o) => o.value === value);
  }
</script>

<label class="select select-sm w-full">
  <span class="label">{label}</span>
  <select aria-label={label} onchange={(e) => change(e.currentTarget)}>
    {#each options as option (option.value)}
      <option value={String(option.value)} selected={option.value === value}>
        {option.name}
      </option>
    {/each}
  </select>
</label>
