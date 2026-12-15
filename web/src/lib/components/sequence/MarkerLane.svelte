<!--
  @component
  The markers, under the ruler, each starting a chapter that runs until the next. Drag one
  to move it, click it to go to it, and double-click it to change it.
-->
<script lang="ts" module>
  export const MARKERS_PX = 24;
</script>

<script lang="ts">
  import type { Marker } from "#lib/chapters.js";
  import type { SequenceProject } from "#lib/sequenceProject.js";

  import PhRepeatDuotone from "~icons/ph/repeat-duotone";
  import PhWarningDuotone from "~icons/ph/warning-duotone";

  import { INTRO, sortedMarkers } from "#lib/chapters.js";
  import { totalFrames } from "#lib/sequenceProject.js";
  import MarkerModal from "./MarkerModal.svelte";

  interface Props {
    project: SequenceProject;
    pxPerFrame: number;
    snapFrame: (frame: number) => number;
    onSeek: (frame: number) => void;
    /** Markers whose chapters' ends don't lead back into their starts */
    loopJumps: string[];
    /** Set while a marker's being dragged */
    busy?: boolean;
  }
  let {
    project = $bindable(),
    pxPerFrame,
    snapFrame,
    onSeek,
    loopJumps,
    busy = $bindable(false),
  }: Props = $props();

  const markers = $derived(sortedMarkers(project));
  const end = $derived(totalFrames(project));

  interface Dragging {
    id: string;
    startX: number;
    startFrame: number;
    moved: boolean;
  }
  let dragging: Dragging | undefined = $state();
  let editing: Marker | undefined = $state();

  $effect(() => {
    busy = !!dragging;
  });

  function start(event: PointerEvent, marker: Marker) {
    if (event.button !== 0) return;
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    dragging = { id: marker.id, startX: event.clientX, startFrame: marker.frame, moved: false };
  }

  function move(event: PointerEvent) {
    if (!dragging) return;
    const dx = event.clientX - dragging.startX;
    if (!dragging.moved && Math.abs(dx) < 3) return;
    dragging.moved = true;
    const frame = Math.max(0, snapFrame(dragging.startFrame + Math.round(dx / pxPerFrame)));
    const marker = project.markers?.find((m) => m.id === dragging?.id);
    // Not onto another marker, which would leave a chapter with nothing in it
    const taken = project.markers?.some((m) => m.id !== dragging?.id && m.frame === frame);
    if (marker && !taken) marker.frame = frame;
  }

  function stop(marker: Marker) {
    if (dragging && !dragging.moved) onSeek(marker.frame);
    dragging = undefined;
  }

  function save(changed: Omit<Marker, "id">) {
    const marker = project.markers?.find((m) => m.id === editing?.id);
    if (marker) Object.assign(marker, changed);
    editing = undefined;
  }

  function remove() {
    project.markers = project.markers?.filter((m) => m.id !== editing?.id);
    editing = undefined;
  }
</script>

<div
  class="bg-base-100 border-base-300 sticky top-6 z-30 border-b text-xs"
  style="height: {MARKERS_PX}px;"
  data-testid="marker-lane">
  {#if markers.length > 0 && markers[0].frame > 0}
    <div
      class="absolute inset-y-0 flex items-center overflow-hidden px-1 whitespace-nowrap opacity-50"
      style="left: 0; width: {markers[0].frame * pxPerFrame}px;">
      {INTRO}
    </div>
  {/if}
  {#each markers as marker, i (marker.id)}
    {@const next = markers[i + 1]?.frame ?? Math.max(end, marker.frame + 1)}
    {@const times = marker.repeat ? 1 : (marker.times ?? 1)}
    {@const jumps = (marker.repeat || times > 1) && loopJumps.includes(marker.id)}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div
      role="button"
      tabindex="-1"
      class="border-accent absolute inset-y-0 flex cursor-grab touch-none items-center gap-1 overflow-hidden border-l-2 px-1 whitespace-nowrap active:cursor-grabbing {i %
      2
        ? 'bg-accent/10'
        : 'bg-accent/20'}"
      style="left: {marker.frame * pxPerFrame}px; width: {Math.max(1, next - marker.frame) *
        pxPerFrame}px;"
      title="{marker.name}: {marker.repeat
        ? 'repeats'
        : times > 1
          ? `plays ${times} times`
          : 'plays once'}{jumps
        ? `. Its last frame doesn't look like its first, so it may jump as it goes round`
        : ''}. Drag to move it, double-click to change it."
      data-marker={marker.id}
      onpointerdown={(e) => start(e, marker)}
      onpointermove={move}
      onpointerup={() => stop(marker)}
      onpointercancel={() => (dragging = undefined)}
      onclick={(e) => e.stopPropagation()}
      ondblclick={(e) => {
        e.stopPropagation();
        editing = marker;
      }}>
      <span class="truncate font-semibold">{marker.name}</span>
      {#if marker.repeat}
        <PhRepeatDuotone class="shrink-0" aria-label="Repeats" />
      {:else if times > 1}
        <span class="shrink-0 font-semibold" aria-label="Plays {times} times">×{times}</span>
      {/if}
      {#if jumps}
        <PhWarningDuotone class="text-warning shrink-0" aria-label="May jump as it repeats" />
      {/if}
    </div>
  {/each}
</div>

{#if editing}
  <MarkerModal
    marker={editing}
    others={markers.filter((m) => m.id !== editing?.id)}
    stepTimeMs={project.step_time_ms}
    jumps={loopJumps.includes(editing.id)}
    onSave={save}
    onDelete={remove}
    onClose={() => (editing = undefined)} />
{/if}
