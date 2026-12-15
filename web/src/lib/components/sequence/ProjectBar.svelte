<script lang="ts">
  import type { Scene } from "#lib/client/index.js";
  import type { EditorDocument } from "#lib/editorDocument.svelte.js";
  import type { Transport } from "#lib/editorTransport.svelte.js";
  import type { LayoutIndex } from "#lib/layout.js";
  import type { PopoutLink } from "#lib/popoutLink.svelte.js";

  import PhArrowSquareOutDuotone from "~icons/ph/arrow-square-out-duotone";
  import PhFireDuotone from "~icons/ph/fire-duotone";
  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
  import PhLightbulbFilamentDuotone from "~icons/ph/lightbulb-filament-duotone";
  import PhPauseDuotone from "~icons/ph/pause-duotone";
  import PhPlayDuotone from "~icons/ph/play-duotone";
  import PhUsersThreeDuotone from "~icons/ph/users-three-duotone";

  import { done } from "#lib/api.js";
  import { bakeProject } from "#lib/bake.js";
  import { runSequence } from "#lib/client/index.js";
  import { changeFrameRate, FRAME_RATES } from "#lib/sequenceProject.js";
  import { formatTime } from "#lib/timecode.js";
  import { notify, updateStatus } from "#lib/utils.js";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";

  /** The sequence editor's project bar: playing it, and what's done with the whole project */
  interface Props {
    doc: EditorDocument;
    transport: Transport;
    popout: PopoutLink;
    index: LayoutIndex;
    scenesByName: Record<string, Scene>;
  }
  let { doc, transport, popout, index, scenesByName }: Props = $props();

  /** Only shown once it's loaded */
  const project = $derived(doc.project!);

  const usualRate = $derived(
    FRAME_RATES.some((r) => r.stepTimeMs === doc.project?.step_time_ms),
  );

  /** Moves everything to the nearest frame at the new rate, keeping it at the same time */
  function setFrameRate(stepTimeMs: number) {
    if (!doc.project || stepTimeMs === doc.project.step_time_ms) return;
    const was = doc.project.step_time_ms;
    doc.project = changeFrameRate($state.snapshot(doc.project), stepTimeMs);
    transport.currentFrame = Math.round((transport.currentFrame * was) / stepTimeMs);
  }

  let baking = $state(false);
  let bakeProgress = $state(0);

  /** Bakes the project, then either goes to the sequences, or plays it on the lights and
   * stays, so it can be changed and tried again */
  const bake = async (play = false) => {
    if (!project) return;

    baking = true;
    bakeProgress = 0;
    const filename = `${project.name}.fseq`;
    const baked = await bakeProject(project, index, scenesByName, filename, (done) => {
      bakeProgress = done;
    });
    baking = false;
    const { error, playlist, chapters } = baked;

    // With chapters, the sequence plays as a whole, for trying it out
    if (error) {
      notify(`${error}`, "error");
    } else if (play) {
      const played = await runSequence({ path: { sequence: filename } });
      if (done(played, `play ${filename}, though it's baked`)) {
        notify(`Baked, and playing on the lights`, "success");
      }
      await updateStatus();
    } else if (playlist) {
      const n = `${chapters} chapter${chapters === 1 ? "" : "s"}`;
      notify(
        chapters > 0
          ? `Baked as ${filename}, and ${n} in the playlist ${playlist}`
          : `Baked as ${filename}, which the playlist ${playlist} plays, as there are no markers`,
        "success",
      );
      await goto(resolve("/playlists"));
    } else {
      notify(`Baked as ${filename}`, "success");
      await goto(resolve("/sequences"));
    }
  };
</script>

<div class="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Project">
  <button
    class="btn btn-sm"
    onclick={transport.togglePlaying}
    aria-label={transport.playing ? "Pause" : "Play"}
    title="Space">
    {#if transport.playing}
      <PhPauseDuotone />
      Pause
    {:else}
      <PhPlayDuotone />
      Play
    {/if}
  </button>
  <span class="text-base-content/60 text-sm tabular-nums">
    Frame {transport.currentFrame} · {formatTime(transport.currentFrame, project.step_time_ms)}
  </span>
  <label class="select select-sm w-auto shrink-0">
    <span class="label">Frame rate</span>
    <select
      value={project.step_time_ms}
      onchange={(e) => setFrameRate(Number(e.currentTarget.value))}>
      {#each FRAME_RATES as rate (rate.stepTimeMs)}
        <option value={rate.stepTimeMs}>{rate.label}</option>
      {/each}
      {#if !usualRate}
        <option value={project.step_time_ms}>
          {Math.round(100000 / project.step_time_ms) / 100} fps
        </option>
      {/if}
    </select>
  </label>
  <button
    class="btn btn-primary btn-sm"
    disabled={doc.saving}
    onclick={doc.save}
    title="Ctrl+S">
    <PhFloppyDiskDuotone />
    Save
  </button>
  <button class="btn btn-sm" disabled={baking} onclick={() => bake()}>
    <PhFireDuotone />
    {baking ? `Baking ${Math.round(bakeProgress * 100)}%` : "Bake"}
  </button>
  <button
    class="btn btn-secondary btn-sm"
    disabled={baking}
    onclick={() => bake(true)}
    title="Bake, then play it once on the real lights">
    <PhLightbulbFilamentDuotone />
    Bake and play
  </button>
  <button class="btn btn-sm" onclick={popout.popOut}>
    <PhArrowSquareOutDuotone />
    Pop out
  </button>
  <a
    class="btn btn-sm"
    href={resolve("/layout")}
    target="_blank"
    title="Opens the layout in another tab. Changes appear here when you come back.">
    <PhUsersThreeDuotone />
    Edit groups
  </a>
</div>
