/**
 * How much of the window the sequence editor's preview has, when the editor fills it.
 * The bar between the preview and the timeline is dragged to share the window between
 * them, and the height's kept for next time.
 */
import * as prefs from "#lib/prefs.svelte.js";

export const MIN_PREVIEW_PX = 120;
/** Room kept for the timeline below the preview */
export const MIN_TIMELINE_PX = 240;
/** The rest of the page, above and around the two */
const PAGE_PX = 200;

export class PreviewSize {
  windowHeight = $state(typeof window === "undefined" ? 900 : window.innerHeight);
  #wanted = $state(prefs.previewHeight.value);
  readonly height = $derived(
    Math.round(
      Math.max(
        MIN_PREVIEW_PX,
        Math.min(this.#wanted, this.windowHeight - MIN_TIMELINE_PX - PAGE_PX),
      ),
    ),
  );
  #dragging: { y: number; from: number } | undefined;

  #keep(height: number) {
    this.#wanted = height;
    prefs.previewHeight.value = height;
  }

  start = (e: PointerEvent) => {
    this.#dragging = { y: e.clientY, from: this.height };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  move = (e: PointerEvent) => {
    if (this.#dragging) this.#wanted = this.#dragging.from + e.clientY - this.#dragging.y;
  };

  end = () => {
    if (!this.#dragging) return;
    this.#dragging = undefined;
    this.#keep(this.height);
  };

  /** The arrow keys, on the bar while it has the focus */
  nudge = (e: KeyboardEvent) => {
    const by = { ArrowUp: -20, ArrowDown: 20 }[e.key];
    if (!by) return;
    e.preventDefault();
    this.#keep(this.height + by);
  };
}
