<script>
  import PhList from "~icons/ph/list";

  import { resolve } from "$app/paths";

  // Buttons normally use the page's colors, which don't show up on this bar
  const button =
    "btn btn-ghost text-neutral-content hover:bg-neutral-content/10 border-none shadow-none";
</script>

<div class="navbar bg-neutral text-neutral-content lg:hidden">
  <label for="drawer" aria-label="Open menu" class="{button} btn-square">
    <PhList class="size-6" />
  </label>

  <a class="{button} text-xl" href={resolve("/")}>LEDPlayr</a>
</div>
