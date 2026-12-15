<script lang="ts">
  import type { SequenceProject } from "#lib/sequenceProject.js";

  import PhPlugsDuotone from "~icons/ph/plugs-duotone";
  import PhXBold from "~icons/ph/x-bold";

  import { Canvas } from "@threlte/core";
  import { onDestroy, onMount } from "svelte";

  import { got } from "#lib/api.js";
  import { getProject } from "#lib/client/index.js";
  import CameraSelect from "#lib/components/sequence/CameraSelect.svelte";
  import VirtualDisplay from "#lib/components/VirtualDisplay.svelte";
  import { EditorLink } from "#lib/editorLink.svelte.js";
  import { ProjectPreview } from "#lib/projectPreview.svelte.js";
  import { normalizeProject } from "#lib/sequenceProject.js";
  import { createPreviewChannel } from "#lib/stores.js";
  import { page } from "$app/state";

  const projectName = page.params.name ?? "";

  let project: SequenceProject | undefined = $state();

  // Where the editor's playhead is
  const channel = createPreviewChannel(projectName);
  onDestroy(() => channel.close());

  // The project as it's edited, saved or not. Tells the editor this window's open, so
  // it can hide its own preview.
  const editor = new EditorLink(projectName, (p) => (project = normalizeProject(p)));
  onMount(() => editor.start());

  const preview = new ProjectPreview(
    () => project,
    () => $channel.frame,
  );

  let sceneRef: ReturnType<typeof VirtualDisplay> | undefined = $state();
  $effect(() => {
    if (sceneRef && preview.scene) sceneRef.restoreCamera(preview.scene);
  });

  onMount(async () => {
    const [saved] = await Promise.all([
      getProject({ path: { name: projectName } }),
      preview.load(),
    ]);
    const data = got(saved, `open ${projectName}`);
    if (data && !editor.fromEditor) project = normalizeProject(data);
  });
</script>

<svelte:head>
  <title>LEDPlayr: Sequence Editor Popout - {projectName}</title>
</svelte:head>

<div class="fixed inset-0 overflow-hidden bg-neutral-900">
  <CameraSelect
    class="absolute top-2 left-2 z-10"
    scenes={preview.scenes}
    bind:value={preview.sceneName} />

  {#if project && preview.index}
    <Canvas>
      <VirtualDisplay
        index={preview.index}
        colors={preview.colors}
        meshes={preview.meshes}
        bind:this={sceneRef} />
    </Canvas>
  {/if}

  {#if !editor.editorOpen}
    <div
      class="absolute inset-0 z-20 flex items-center justify-center bg-black/60 p-4"
      data-testid="editor-gone">
      <div role="alert" class="alert alert-soft alert-vertical max-w-sm text-center">
        <PhPlugsDuotone class="size-8" />
        <div>
          <h3 class="font-bold">The editor isn't open any more</h3>
          <p class="text-sm opacity-70">
            Open {projectName} in the editor again to carry on, or close this window.
          </p>
        </div>
        <button class="btn btn-sm" onclick={() => window.close()}>
          <PhXBold /> Close
        </button>
      </div>
    </div>
  {/if}
</div>
