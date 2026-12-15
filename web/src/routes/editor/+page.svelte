<script lang="ts">
  import type { NeedsBaking, ProjectSummary } from "#lib/client/index.js";

  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
  import PhCopyDuotone from "~icons/ph/copy-duotone";
  import PhFilmSlateDuotone from "~icons/ph/film-slate-duotone";
  import PhFireDuotone from "~icons/ph/fire-duotone";
  import PhMusicNotesDuotone from "~icons/ph/music-notes-duotone";
  import PhPlusCircleDuotone from "~icons/ph/plus-circle-duotone";
  import PhSpinner from "~icons/ph/spinner";
  import PhStackDuotone from "~icons/ph/stack-duotone";

  import { onMount } from "svelte";

  import { delProject, getProject, listProjects, saveProject } from "#lib/client/index.js";
  import Delete from "#lib/components/Delete.svelte";
  import Empty from "#lib/components/Empty.svelte";
  import FormDialog from "#lib/components/FormDialog.svelte";
  import { copyName, duplicateProject, projectNameProblem } from "#lib/projectName.js";
  import { bakeSaved } from "#lib/rebake.js";
  import { DEFAULT_STEP_TIME_MS, FRAME_RATES, PROJECT_VERSION } from "#lib/sequenceProject.js";
  import { notify } from "#lib/utils.js";
  import { resolve } from "$app/paths";

  let projects: ProjectSummary[] = $state([]);

  /** Why a project's sequence isn't up to date, on its card */
  const BAKE_REASONS: Record<NeedsBaking, string> = {
    never_baked: "Not baked yet",
    changed: "Changed since it was baked",
    layout_changed: "The layout's changed since it was baked",
  };
  let newProjectName = $state("");
  let newStepTimeMs = $state(DEFAULT_STEP_TIME_MS);

  onMount(async () => {
    await loadProjects();
  });

  /** The project being baked from its card, and how far it's got */
  let baking: { name: string; progress: number } | undefined = $state();

  async function bake(name: string) {
    baking = { name, progress: 0 };
    const baked = await bakeSaved(name, (progress) => (baking = { name, progress }));
    baking = undefined;
    if (baked.error) {
      notify(baked.error, "error");
    } else {
      const chapters = baked.chapters
        ? `, and ${baked.chapters} chapter${baked.chapters === 1 ? "" : "s"} in the playlist ${baked.playlist}`
        : "";
      notify(`Baked ${name}${chapters}`, "success");
    }
    await loadProjects();
  }

  const loadProjects = async () => {
    const { data, error } = await listProjects();
    if (data) {
      projects = data;
    } else {
      projects = [];
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  const createProject = async (event: Event) => {
    event.preventDefault();

    const name = newProjectName.trim();
    if (!name) return;

    const problem = projectNameProblem(
      name,
      projects.map((p) => p.name),
    );
    if (problem) {
      notify(problem, "error");
      return;
    }

    const { error } = await saveProject({
      path: { name },
      body: {
        version: PROJECT_VERSION,
        name,
        step_time_ms: newStepTimeMs,
        duration_frames: 0,
        audio_clips: [],
        lyrics: [],
        layers: [],
      },
    });

    if (error) {
      notify(`${error.error}`, "error");
    } else {
      newProjectName = "";
      await loadProjects();
    }
  };

  // The project being duplicated, and what the copy will be called
  let duplicating: string | undefined = $state();
  let duplicateOpen = $state(false);
  let duplicateName = $state("");
  const duplicateProblem = $derived(
    projectNameProblem(
      duplicateName,
      projects.map((p) => p.name),
    ),
  );

  function startDuplicate(name: string) {
    duplicating = name;
    duplicateName = copyName(
      name,
      projects.map((p) => p.name),
    );
    duplicateOpen = true;
  }

  async function saveDuplicate(): Promise<boolean> {
    if (!duplicating) return false;
    // Another tab could have made a project with the name since the list was loaded
    await loadProjects();
    const problem = projectNameProblem(
      duplicateName,
      projects.map((p) => p.name),
    );
    if (problem) {
      notify(problem, "error");
      return false;
    }

    const { data, error } = await getProject({ path: { name: duplicating } });
    if (!data) {
      notify(`${error?.error ?? `Couldn't open ${duplicating}`}`, "error");
      return false;
    }
    const name = duplicateName.trim();
    const { error: saveError } = await saveProject({
      path: { name },
      body: duplicateProject(data as { name: string }, name),
    });
    if (saveError) {
      notify(`${saveError.error}`, "error");
      return false;
    }
    notify(`Made ${name}, a copy of ${duplicating}`, "success");
    await loadProjects();
    return true;
  }

  const deleteProject = async (name: string) => {
    const { error } = await delProject({ path: { name } });
    if (error) {
      notify(`${error.error}`, "error");
    } else {
      await loadProjects();
    }
  };
</script>

<svelte:head>
  <title>LEDPlayr: Sequence Editor</title>
</svelte:head>

<div class="p-5">
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <h1 class="text-2xl">Sequence Editor</h1>

    <div class="flex items-center gap-2">
      <form onsubmit={createProject} class="join">
        <label class="input input-sm join-item">
          <span class="label">Name</span>
          <input type="text" bind:value={newProjectName} placeholder="New project name" />
        </label>
        <!-- Squeezed any narrower, its arrow covers the rate -->
        <label class="select select-sm join-item w-auto shrink-0">
          <span class="label">Frame rate</span>
          <select bind:value={newStepTimeMs}>
            {#each FRAME_RATES as rate (rate.stepTimeMs)}
              <option value={rate.stepTimeMs}>{rate.label}</option>
            {/each}
          </select>
        </label>
        <button
          type="submit"
          class="btn btn-primary btn-sm join-item"
          disabled={!newProjectName.trim()}>
          <PhPlusCircleDuotone />
          Create
        </button>
      </form>
      <button class="btn btn-sm btn-square" onclick={loadProjects} aria-label="Refresh">
        <PhArrowsClockwise />
      </button>
    </div>
  </div>

  {#if projects.length > 0}
    <div class="grid grid-cols-1 gap-3 @2xl:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-4">
      {#each projects as p (p.name)}
        <div class="border-base-300 bg-base-100 flex flex-col gap-2 rounded-lg border p-3">
          <div class="flex items-start justify-between gap-2">
            <div class="flex min-w-0 items-center gap-2">
              <PhFilmSlateDuotone class="text-primary flex-none text-xl" />
              <span class="truncate font-semibold" title={p.name}>{p.name}</span>
            </div>
            <div class="flex flex-none items-center gap-1">
              {#if p.needs_baking}
                <!-- It bakes as it was last saved, as the Sequences page's rebake does -->
                <button
                  class="tooltip tooltip-right btn btn-ghost btn-sm btn-square text-warning"
                  data-tip={baking?.name === p.name
                    ? `Baking ${Math.round(baking.progress * 100)}%`
                    : `${BAKE_REASONS[p.needs_baking]}. Click to bake it.`}
                  aria-label="Bake {p.name}: {BAKE_REASONS[p.needs_baking]}"
                  disabled={baking !== undefined}
                  onclick={() => bake(p.name)}
                  data-testid="needs-baking">
                  {#if baking?.name === p.name}
                    <PhSpinner class="animate-spin" aria-hidden="true" />
                  {:else}
                    <PhFireDuotone />
                  {/if}
                </button>
              {/if}
              <button
                class="btn btn-ghost btn-sm btn-square"
                onclick={() => startDuplicate(p.name)}
                aria-label="Duplicate {p.name}"
                title="Duplicate">
                <PhCopyDuotone />
              </button>
              <Delete
                showText={false}
                dense
                ondelete={() => deleteProject(p.name)}
                aria-label="Delete {p.name}" />
            </div>
          </div>

          <div class="text-base-content/60 flex flex-col gap-1 text-xs">
            <div class="flex items-center gap-1">
              <PhMusicNotesDuotone class="flex-none" />
              <span class="truncate">
                {p.audio_clip_count > 0
                  ? `${p.audio_clip_count} audio clip${p.audio_clip_count === 1 ? "" : "s"}`
                  : "No audio"}
              </span>
            </div>
            <div class="flex items-center gap-1">
              <PhStackDuotone class="flex-none" />
              <span>
                {p.layer_count} layer{p.layer_count === 1 ? "" : "s"} · {p.duration_frames} frames
                at {Math.round(100000 / p.step_time_ms) / 100} fps
              </span>
            </div>
          </div>

          <a href={resolve("/editor/[name]", { name: p.name })} class="btn btn-sm mt-1">
            Open
          </a>
        </div>
      {/each}
    </div>
  {:else}
    <Empty>No projects yet. Name one above and press Create.</Empty>
  {/if}
</div>

<FormDialog
  bind:open={duplicateOpen}
  title="Duplicate {duplicating}"
  canSave={!duplicateProblem}
  saveLabel="Duplicate"
  saveIcon={PhCopyDuotone}
  onSave={saveDuplicate}>
  <p class="text-sm opacity-70">
    A copy of everything in the project. It's baked to a sequence of its own name.
  </p>
  <label class="input input-sm w-full">
    <span class="label">Name</span>
    <!-- svelte-ignore a11y_autofocus -->
    <input type="text" bind:value={duplicateName} autofocus />
  </label>
  {#if duplicateProblem && duplicateName.trim()}
    <p class="text-error text-sm">{duplicateProblem}</p>
  {/if}
</FormDialog>
