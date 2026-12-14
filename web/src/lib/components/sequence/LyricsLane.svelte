<script lang="ts" module>
  /** A lyrics lane is taller than a layer: it has phrases, words and shapes */
  export const LYRICS_ROW_HEIGHT_PX = 60;
</script>

<script lang="ts">
  import type { Dictionary, LyricsTrack, Phrase } from "#lib/lipSync.js";

  import { moveBoundary, phraseAt, shapesOf, shiftPhrase } from "#lib/lipSync.js";

  /**
   * One lyrics track on the timeline, as three strips: its phrases, their words, and the
   * words' mouth shapes. Phrases are dragged to move them, and their edges to change how
   * long they are, which spreads their words again. The boundary between two words is
   * dragged to fit them to the singing. Clicking a phrase selects it, like a clip, and
   * double-clicking it edits it. Clicking a word edits that.
   */
  interface Props {
    track: LyricsTrack;
    pxPerFrame: number;
    /** Snaps a frame to the ruler, if snapping is on */
    snapFrame: (frame: number) => number;
    /** Until it's loaded, words can't be fitted, and unknown ones aren't shown */
    dictionary: Dictionary | undefined;
    onEditPhrase: (phrase: Phrase) => void;
    onEditWord: (phrase: Phrase, index: number) => void;
    /** A click on a phrase. With `add`, it's added to or taken from the selection. */
    onSelectPhrase: (phrase: Phrase, add: boolean) => void;
    /** A click on an empty part of the lane, which picks it for pasting phrases into */
    onPick: () => void;
    selectedIds: string[];
    /** Where phrases are pasted */
    active: boolean;
  }
  let {
    track = $bindable(),
    pxPerFrame,
    snapFrame,
    dictionary,
    onEditPhrase,
    onEditWord,
    onSelectPhrase,
    onPick,
    selectedIds,
    active,
  }: Props = $props();

  const PHRASE_PX = 18;
  const WORD_PX = 22;

  const CLICK_THRESHOLD_PX = 3;

  /** What's being dragged: a phrase, one of its edges, or the boundary after a word */
  interface Drag {
    phrase: Phrase;
    part: "phrase" | "left" | "right" | number;
    /** Where the pointer was along the lane, which scrolls with it, unlike the screen */
    startX: number;
    /** The phrase's start and end, or the boundary, when the drag started */
    from: number;
    to: number;
    /** Where the phrase can go without overlapping another */
    lower: number;
    upper: number;
    moved: boolean;
  }
  let drag: Drag | undefined = $state();

  let laneEl: HTMLElement | undefined = $state();
  const alongLane = (event: PointerEvent) =>
    event.clientX - (laneEl?.getBoundingClientRect().left ?? 0);

  function start(event: PointerEvent, phrase: Phrase, part: Drag["part"]) {
    event.stopPropagation();
    const sorted = [...track.phrases].sort((a, b) => a.start_frame - b.start_frame);
    const index = sorted.findIndex((p) => p.id === phrase.id);
    const before = sorted[index - 1];
    const after = sorted[index + 1];
    const boundary =
      typeof part === "number"
        ? phrase.words[part].start_frame + phrase.words[part].length_frames
        : phrase.start_frame;
    drag = {
      phrase,
      part,
      startX: alongLane(event),
      from: boundary,
      to: phrase.start_frame + phrase.length_frames,
      lower: before ? before.start_frame + before.length_frames : 0,
      upper: after ? after.start_frame : Infinity,
      moved: false,
    };
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent) {
    if (!drag) return;
    const pixels = alongLane(event) - drag.startX;
    if (Math.abs(pixels) >= CLICK_THRESHOLD_PX) drag.moved = true;
    if (!drag.moved) return;
    const frames = Math.round(pixels / pxPerFrame);
    const { phrase, part } = drag;

    if (typeof part === "number") {
      if (dictionary)
        moveBoundary(phrase, part, snapFrame(drag.from + frames), dictionary, track.spellings);
    } else if (part === "phrase") {
      const length = drag.to - drag.from;
      const wanted = snapFrame(drag.from + frames);
      const at = Math.max(drag.lower, Math.min(wanted, drag.upper - length));
      shiftPhrase(phrase, at - phrase.start_frame);
    } else if (dictionary) {
      // Changing how long it is spreads its words again
      const [from, to] =
        part === "left"
          ? [
              Math.max(drag.lower, Math.min(snapFrame(drag.from + frames), drag.to - 1)),
              drag.to,
            ]
          : [
              drag.from,
              Math.min(drag.upper, Math.max(snapFrame(drag.to + frames), drag.from + 1)),
            ];
      if (from === phrase.start_frame && to === phrase.start_frame + phrase.length_frames)
        return;
      const respaced = phraseAt(
        phrase.text,
        { start_frame: from, length_frames: to - from },
        dictionary,
        track.spellings,
        phrase.id,
      );
      Object.assign(phrase, respaced);
    }
  }

  function end(click: () => void) {
    const clicked = drag && !drag.moved;
    drag = undefined;
    if (clicked) click();
  }

  const known = (word: string) =>
    !dictionary || shapesOf(word, dictionary, track.spellings).known;
  const x = (frame: number) => frame * pxPerFrame;
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
  bind:this={laneEl}
  class="border-base-300 relative border-b {active ? 'bg-base-300/60' : 'bg-base-200/50'}"
  style="height: {LYRICS_ROW_HEIGHT_PX}px;"
  onclick={onPick}>
  {#each track.phrases as phrase (phrase.id)}
    {@const selected = selectedIds.includes(phrase.id)}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div
      class={[
        "text-accent-content absolute top-0 cursor-grab touch-none overflow-hidden rounded-sm px-1 text-xs whitespace-nowrap active:cursor-grabbing",
        selected ? "bg-accent ring-primary ring-2 ring-inset" : "bg-accent/70",
      ]}
      style="left: {x(phrase.start_frame)}px; width: {x(
        phrase.length_frames,
      )}px; height: {PHRASE_PX}px;"
      title={phrase.text}
      data-testid="phrase"
      data-phrase={phrase.id}
      aria-selected={selected}
      onclick={(e) => e.stopPropagation()}
      ondblclick={(e) => {
        e.stopPropagation();
        onEditPhrase(phrase);
      }}
      onpointerdown={(e) => start(e, phrase, "phrase")}
      onpointermove={move}
      onpointerup={(e) =>
        end(() => onSelectPhrase(phrase, e.shiftKey || e.ctrlKey || e.metaKey))}>
      {#each ["left", "right"] as const as edge (edge)}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div
          class={[
            "absolute top-0 z-10 h-full w-1.5 cursor-ew-resize touch-none pointer-coarse:w-4",
            edge === "left" ? "left-0" : "right-0",
          ]}
          aria-label="Change how long it is"
          onclick={(e) => e.stopPropagation()}
          onpointerdown={(e) => start(e, phrase, edge)}
          onpointermove={move}
          onpointerup={() => end(() => {})}>
        </div>
      {/each}
      {phrase.text}
    </div>

    {#each phrase.words as word, index (index)}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div
        class={[
          "border-base-content/30 bg-base-100 absolute cursor-pointer overflow-hidden border-r px-0.5 text-xs whitespace-nowrap",
          !known(word.text) && "text-warning font-semibold underline decoration-wavy",
        ]}
        style="left: {x(word.start_frame)}px; width: {x(
          word.length_frames,
        )}px; top: {PHRASE_PX}px; height: {WORD_PX}px;"
        title={known(word.text)
          ? word.text
          : `${word.text} isn't in the dictionary: click to give it a spelling`}
        data-testid="word"
        onclick={(e) => {
          e.stopPropagation();
          onEditWord(phrase, index);
        }}>
        {word.text}
      </div>
      {#if index < phrase.words.length - 1}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div
          class="hover:bg-primary/40 absolute z-10 w-1.5 -translate-x-1/2 cursor-ew-resize touch-none pointer-coarse:w-4"
          style="left: {x(
            word.start_frame + word.length_frames,
          )}px; top: {PHRASE_PX}px; height: {WORD_PX}px;"
          aria-label="Move the boundary after {word.text}"
          data-testid="boundary"
          onclick={(e) => e.stopPropagation()}
          onpointerdown={(e) => start(e, phrase, index)}
          onpointermove={move}
          onpointerup={() => end(() => {})}>
        </div>
      {/if}
      {#each word.shapes as shape, s (s)}
        <div
          class={[
            "border-base-300 pointer-events-none absolute overflow-hidden border-r text-center text-[10px]/5 ",
            s % 2 ? "bg-base-300/60" : "bg-base-300/30",
          ]}
          style="left: {x(shape.start_frame)}px; width: {x(
            shape.length_frames,
          )}px; top: {PHRASE_PX + WORD_PX}px; height: {LYRICS_ROW_HEIGHT_PX -
            PHRASE_PX -
            WORD_PX}px;"
          title={shape.shape}
          data-testid="shape">
          {shape.shape}
        </div>
      {/each}
    {/each}
  {/each}
</div>
