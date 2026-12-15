<!-- Which controller a model's on, where it comes in its order, and its submodels -->
<script lang="ts">
  import type { Controller, Model } from "#lib/client/index.js";
  import type { LayoutEditor } from "#lib/layoutEditor.svelte.js";

  import { isWiredInParts } from "#lib/shapes/reshape.js";
  import { resolve } from "$app/paths";

  let { editor, model }: { editor: LayoutEditor; model: Model } = $props();

  const controllers = $derived(
    editor.current.controllers.filter((c) =>
      c.wiring.some((w) => "model_id" in w && w.model_id === model.id),
    ),
  );
  // Moving a model that's wired in parts would lose how it was split
  const isSplit = $derived(
    controllers.length > 1 || controllers.some((c) => isWiredInParts(c, model.id)),
  );

  /** "Number 3 of 4" for the model's place on its controller */
  function wiringPosition(controller: Controller): string {
    const models = controller.wiring.filter((w) => "model_id" in w);
    if (models.length === 1) return "The only model on this controller.";
    const position = models.findIndex((w) => w.model_id === model.id) + 1;
    return `Number ${position} of ${models.length} on this controller.`;
  }
</script>

<label class="select select-sm w-full">
  <span class="label">Controller</span>
  <select
    value={controllers[0]?.id ?? ""}
    disabled={isSplit}
    onchange={(e) => editor.wire(model.id, e.currentTarget.value || undefined)}>
    <option value="">Not wired</option>
    {#each editor.current.controllers as c (c.id)}
      <option value={c.id}>{c.name}</option>
    {/each}
  </select>
</label>
<p class="text-sm opacity-70">
  {model.nodes.length} lights.
  {#if isSplit}
    Wired in parts on {controllers.map((c) => c.name).join(", ")}.
  {:else if controllers[0]}
    {wiringPosition(controllers[0])}
  {/if}
  {#each controllers as c (c.id)}
    <a class="link" href={resolve(`/controllers?controller=${c.id}`)}>
      Change the order on {c.name}
    </a>
  {/each}
</p>
<p class="text-sm opacity-70">
  {model.submodels.length === 1 ? "1 submodel." : `${model.submodels.length} submodels.`}
  <a class="link" href={resolve(`/submodels?model=${model.id}`)}>Edit submodels</a>
</p>
