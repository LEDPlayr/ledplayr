<script lang="ts">
  import type { ProjectSummary } from "#lib/client/index.js";

  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
  import PhFilmSlateDuotone from "~icons/ph/film-slate-duotone";
  import PhMusicNotesDuotone from "~icons/ph/music-notes-duotone";
  import PhPlusDuotone from "~icons/ph/plus-duotone";
  import PhStackDuotone from "~icons/ph/stack-duotone";

  import { onMount } from "svelte";

  import { delProject, listProjects, saveProject } from "#lib/client/index.js";
  import Delete from "#lib/components/Delete.svelte";
  import { DEFAULT_STEP_TIME_MS, FRAME_RATES, PROJECT_VERSION } from "#lib/sequenceProject.js";
  import { notify } from "#lib/utils.js";
  import { resolve } from "$app/paths";

  let projects: ProjectSummary[] = $state([]);
  let newProjectName = $state("");
  let newStepTimeMs = $state(DEFAULT_STEP_TIME_MS);

  onMount(async () => {
    await loadProjects();
  });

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

    // No dots allowed: a dotted name would 404 against the SPA fallback
    // route (src/web/files.rs::static_handler treats any unmatched path
    // containing '.' as a missing static asset).
    if (name.includes(".")) {
      notify("Project name cannot contain a dot", "error");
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
          <PhPlusDuotone />
          Create
        </button>
      </form>
      <button class="btn btn-ghost btn-sm" onclick={loadProjects} aria-label="Refresh">
        <PhArrowsClockwise />
      </button>
    </div>
  </div>

  {#if projects.length > 0}
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {#each projects as p (p.name)}
        <div class="border-base-300 bg-base-100 flex flex-col gap-2 rounded-lg border p-3">
          <div class="flex items-start justify-between gap-2">
            <div class="flex min-w-0 items-center gap-2">
              <PhFilmSlateDuotone class="text-primary flex-none text-xl" />
              <span class="truncate font-semibold" title={p.name}>{p.name}</span>
            </div>
            <Delete showText={false} callback={() => deleteProject(p.name)} />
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

          <a
            href={resolve("/sequences/projects/[name]", { name: p.name })}
            class="btn btn-sm mt-1">
            Open
          </a>
        </div>
      {/each}
    </div>
  {:else}
    <p class="text-gray-500">No sequence-editor projects yet.</p>
  {/if}
</div>
