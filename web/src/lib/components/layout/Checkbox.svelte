<script lang="ts">
  import { tick } from "svelte";

  interface Props {
    label: string;
    checked: boolean;
    title?: string;
    onChange: (checked: boolean) => void;
  }
  const { label, checked, title, onChange }: Props = $props();

  async function change(input: HTMLInputElement) {
    onChange(input.checked);
    await tick();
    // The user may have been asked, and said no
    input.checked = checked;
  }
</script>

<label class="label text-xs whitespace-normal" {title}>
  <input
    type="checkbox"
    class="checkbox checkbox-sm"
    {checked}
    onchange={(e) => change(e.currentTarget)} />
  {label}
</label>
