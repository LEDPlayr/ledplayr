/**
 * The pop-out's side of its link with the sequence editor, mirroring `PopoutLink`. It
 * says this window's open, takes the project from the editor as it's edited, saved or
 * not, and notices when the editor's gone.
 */
import type { SequenceProject } from "#lib/sequenceProject.js";

import { HEARTBEAT_MS, isOpen, popoutChannel } from "#lib/popout.js";

export class EditorLink {
  /** When the editor was last heard from, on this window's clock. It's given until its
   * first heartbeat to be heard from, as this window opens. */
  heard: number | undefined = $state(Date.now());
  clock = $state(Date.now());
  readonly editorOpen = $derived(isOpen(this.heard, this.clock));
  /** Whether the editor's sent the project, which is newer than the saved one */
  fromEditor = false;

  #channel: ReturnType<typeof popoutChannel>;

  /**
   * @param onProject Called with the project whenever the editor sends it
   * @param onClose Called when the editor asks this window to close
   */
  constructor(
    projectName: string,
    onProject: (project: SequenceProject) => void,
    onClose = () => window.close(),
  ) {
    this.#channel = popoutChannel(projectName);
    this.#channel.listen((message) => {
      if (message.type === "editorClosed") this.heard = undefined;
      else this.heard = this.clock = Date.now();

      if (message.type === "hello") this.#channel.send({ type: "open" });
      else if (message.type === "close") onClose();
      else if (message.type === "project") {
        this.fromEditor = true;
        onProject(message.project);
      }
    });
  }

  /** Says this window's open, and keeps saying so, until the returned function's called
   * as it closes */
  start(): () => void {
    this.#channel.send({ type: "open" });
    const beating = setInterval(() => {
      this.clock = Date.now();
      this.#channel.send({ type: "open" });
    }, HEARTBEAT_MS);
    const closing = () => this.#channel.send({ type: "closed" });
    window.addEventListener("pagehide", closing);
    return () => {
      clearInterval(beating);
      window.removeEventListener("pagehide", closing);
      closing();
      this.#channel.close();
    };
  }
}
