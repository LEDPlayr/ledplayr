/**
 * The editor's side of its pop-out preview, for a second monitor. While the pop-out's
 * open, the editor doesn't show its own preview, and sends the pop-out the project as
 * it's edited.
 */
import type { SequenceProject } from "#lib/sequenceProject.js";

import { HEARTBEAT_MS, isOpen, popoutChannel, popoutWindowName } from "#lib/popout.js";

export class PopoutLink {
  /** When the pop-out was last heard from, on this window's clock */
  heard: number | undefined = $state();
  clock = $state(Date.now());
  readonly poppedOut = $derived(isOpen(this.heard, this.clock));

  #channel: ReturnType<typeof popoutChannel>;

  /**
   * @param onOpened Called as a pop-out opens, so it can be sent where the playhead is.
   *   It'd otherwise start at the first frame, until the playhead next moves.
   */
  constructor(
    private projectName: string,
    private url: string,
    onOpened: () => void,
  ) {
    this.#channel = popoutChannel(projectName);
    this.#channel.listen((message) => {
      if (message.type === "open") {
        const opening = !this.poppedOut;
        this.heard = this.clock = Date.now();
        if (opening) onOpened();
      } else if (message.type === "closed") {
        this.heard = undefined;
      }
    });
  }

  /** Says hello, and keeps saying this window's open, until the returned function's
   * called as it closes */
  start(): () => void {
    // One may still be open from before this window was reloaded
    this.#channel.send({ type: "hello" });
    // So a pop-out can tell when this window's gone
    const ticking = setInterval(() => {
      this.clock = Date.now();
      this.#channel.send({ type: "editor" });
    }, HEARTBEAT_MS);
    const closing = () => this.#channel.send({ type: "editorClosed" });
    window.addEventListener("pagehide", closing);
    return () => {
      clearInterval(ticking);
      window.removeEventListener("pagehide", closing);
      closing();
      this.#channel.close();
    };
  }

  sendProject(project: SequenceProject) {
    this.#channel.send({ type: "project", project });
  }

  popOut = () => {
    const name = popoutWindowName(this.projectName);
    // Opening it again with its address would reload it, so just find it
    if (this.poppedOut) window.open("", name)?.focus();
    else window.open(this.url, name, "popup");
  };

  bringBack = () => {
    this.#channel.send({ type: "close" });
    this.heard = undefined;
  };
}
