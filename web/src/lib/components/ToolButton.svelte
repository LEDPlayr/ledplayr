<!--
  @component
  A square icon button for a toolbar, named in a tooltip when it's pointed at, with its
  key if it has one. A toggle, given `pressed`, shows when it's on. Put buttons that go
  together in a `join`.
-->
<script lang="ts">
  import type { Component } from "svelte";

  interface Props {
    icon: Component;
    /** What it does, which is also its name for screen readers */
    label: string;
    /** The key that does the same, if any */
    keys?: string;
    /** More about it, after its name in the tooltip */
    hint?: string;
    onclick: () => void;
    disabled?: boolean;
    /** For a toggle: whether it's on */
    pressed?: boolean;
    /** Where the tooltip goes */
    tip?: "top" | "bottom";
  }

  const {
    icon: Icon,
    label,
    keys,
    hint,
    onclick,
    disabled = false,
    pressed,
    tip = "bottom",
  }: Props = $props();

  const text = $derived([keys ? `${label} (${keys})` : label, hint].filter(Boolean).join(". "));
</script>

<!-- The tooltip's on the button itself, so it can be one of a `join` -->
<button
  type="button"
  class="btn btn-sm btn-square join-item tooltip"
  class:tooltip-bottom={tip === "bottom"}
  class:btn-active={pressed}
  data-tip={text}
  aria-label={label}
  aria-pressed={pressed}
  {disabled}
  {onclick}>
  <Icon class="size-[18px]" />
</button>
