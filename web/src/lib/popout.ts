/**
 * How the sequence editor and its pop-out preview keep track of each other. The playhead
 * goes over the preview channel in `stores.ts`; this is everything else.
 */
import type { SequenceProject } from "#lib/sequenceProject.js";

export type PopoutMessage =
  /** From the pop-out, as it opens and then every `HEARTBEAT_MS` */
  | { type: "open" }
  /** From the pop-out, as it closes */
  | { type: "closed" }
  /** From the editor, as it opens, asking whether a pop-out is open */
  | { type: "hello" }
  /** From the editor, every `HEARTBEAT_MS` while it's open */
  | { type: "editor" }
  /** From the editor, as it closes */
  | { type: "editorClosed" }
  /** From the editor, whenever the project changes, saved or not */
  | { type: "project"; project: SequenceProject }
  /** From the editor, asking the pop-out to close */
  | { type: "close" };

export const HEARTBEAT_MS = 1000;
/** A window that hasn't been heard from for this long has gone, even if it couldn't say so,
 * such as when its browser crashed. Each window listens for the other's heartbeat. */
export const GONE_AFTER_MS = 3500;

/** One pop-out per project: opening it again finds the same window */
export const popoutWindowName = (projectName: string) => `ledplayr-popout-${projectName}`;

export function popoutChannel(projectName: string) {
  const channel = new BroadcastChannel(`ledplayr-popout-${projectName}`);
  return {
    send: (message: PopoutMessage) => channel.postMessage(message),
    listen: (handle: (message: PopoutMessage) => void) => {
      channel.onmessage = (event: MessageEvent<PopoutMessage>) => handle(event.data);
    },
    close: () => channel.close(),
  };
}

/** Whether the other window's still open, from when it was last heard from */
export function isOpen(lastHeardMs: number | undefined, nowMs: number): boolean {
  return lastHeardMs !== undefined && nowMs - lastHeardMs < GONE_AFTER_MS;
}
