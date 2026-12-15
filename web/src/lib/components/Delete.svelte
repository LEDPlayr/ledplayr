<!--
  The one button for deleting something for good (docs/internals/StyleGuide.md).

  It asks "Are you sure?" on the first press and deletes on the second, unless
  `confirm` is false. Red outline to start; solid red once it's asking, and for `yes`,
  the final answer to a question already asked.
-->
<script lang="ts">
  import PhQuestionMark from "~icons/ph/question-mark";
  import PhTrashDuotone from "~icons/ph/trash-duotone";

  interface Props {
    /** Does the deleting. The button stays disabled until it finishes. */
    ondelete?: () => unknown;
    /** What the button says. */
    text?: string;
    /** False for only the icon, as in a dense row. */
    showText?: boolean;
    /** Ask "Are you sure?" first. False when it's undone easily, or already asked. */
    confirm?: boolean;
    /** The yes to a question already asked: solid, and deletes at once. */
    yes?: boolean;
    /** In a dense row: ghost, until it asks. */
    dense?: boolean;
    size?: "xs" | "sm";
    class?: string;
    "aria-label"?: string;
  }
  const {
    ondelete = () => {},
    text = "Delete",
    showText = true,
    confirm = true,
    yes = false,
    dense = false,
    size = "sm",
    class: cls = "",
    "aria-label": ariaLabel,
  }: Props = $props();

  let asking = $state(false);
  let deleting = $state(false);

  const onclick = async () => {
    if (confirm && !yes && !asking) {
      asking = true;
      return;
    }
    deleting = true;
    try {
      await ondelete();
    } finally {
      deleting = false;
      asking = false;
    }
  };

  const reset = () => {
    if (!deleting) asking = false;
  };
</script>

<!-- Never submits a form it's in -->
<button
  type="button"
  class={[
    "btn btn-error",
    size === "xs" ? "btn-xs" : "btn-sm",
    !showText && "btn-square",
    !asking && !yes && (dense ? "btn-ghost" : "btn-outline"),
    cls,
  ]}
  aria-label={asking ? `Are you sure? ${ariaLabel ?? text}` : (ariaLabel ?? text)}
  disabled={deleting}
  {onclick}
  onfocusout={reset}
  onmouseleave={reset}>
  {#if asking}
    <PhQuestionMark />
  {:else}
    <PhTrashDuotone />
  {/if}
  {#if showText}
    {asking ? "Are you sure?" : text}
  {/if}
</button>
