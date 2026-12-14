/**
 * What's selected in the sequence editor, where pasted things go, and the clipboard:
 * copying, pasting, duplicating, aligning and deleting clips and phrases.
 */
import type { ClipBoard, Pasted } from "#lib/clipEdit.js";
import type { Edge } from "#lib/groupEdit.js";
import type { Clip, SequenceProject } from "#lib/sequenceProject.js";

import {
  addClips,
  copyClips,
  duplicateClips,
  loadClipBoard,
  placeBoard,
  removeClips,
  saveClipBoard,
} from "#lib/clipEdit.js";
import { alignToFrame, describeAligned } from "#lib/groupEdit.js";
import { addPhrases, removePhrases } from "#lib/phraseEdit.js";
import { notify } from "#lib/utils.js";

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** "2 clips", "1 phrase", or "2 clips and 1 phrase" */
export function describeItems(clips: number, phrases: number) {
  const parts = [clips && count(clips, "clip"), phrases && count(phrases, "phrase")];
  return parts.filter(Boolean).join(" and ");
}

export interface SelectionContext {
  readonly project: SequenceProject | undefined;
  /** Where the playhead is, where things are pasted and aligned to */
  readonly currentFrame: number;
  /** Records a change as a step of its own to undo */
  commit(): void;
}

export class EditorSelection {
  selectedIds: string[] = $state([]);
  /** Where pasted clips go */
  activeLayerId: string | undefined = $state();
  /** Where pasted phrases go */
  activeTrackId: string | undefined = $state();
  clipBoard: ClipBoard | undefined = $state.raw();

  constructor(private context: SelectionContext) {}

  isClip = (id: string) =>
    !!this.context.project?.layers.some((l) => l.clips.some((c) => c.id === id));
  isPhrase = (id: string) =>
    !!this.context.project?.lyrics.some((t) => t.phrases.some((p) => p.id === id));

  /** The selected clips and phrases that are still there, as undo can take them away */
  readonly ids = $derived.by(() =>
    this.context.project
      ? this.selectedIds.filter((id) => this.isClip(id) || this.isPhrase(id))
      : [],
  );

  readonly text = $derived(
    describeItems(this.ids.filter(this.isClip).length, this.ids.filter(this.isPhrase).length),
  );

  /** The clipboard, as copied in this tab or another */
  reloadClipBoard = () => {
    this.clipBoard = loadClipBoard();
  };

  #toggle(id: string, add: boolean) {
    if (!add) this.selectedIds = [id];
    else if (this.ids.includes(id)) this.selectedIds = this.ids.filter((s) => s !== id);
    else this.selectedIds = [...this.ids, id];
  }

  selectClip = (layerId: string, clip: Clip, add: boolean) => {
    this.activeLayerId = layerId;
    this.#toggle(clip.id, add);
  };

  selectPhrase = (trackId: string, id: string, add: boolean) => {
    this.activeTrackId = trackId;
    this.#toggle(id, add);
  };

  pickLayer = (layerId: string) => {
    this.activeLayerId = layerId;
    this.selectedIds = [];
  };

  pickTrack = (trackId: string) => {
    this.activeTrackId = trackId;
    this.selectedIds = [];
  };

  select = (ids: string[]) => {
    this.selectedIds = ids;
  };

  /** The project as it is, which can be cloned, unlike a `$state` */
  #plain() {
    return $state.snapshot(this.context.project) as SequenceProject;
  }

  copy = () => {
    const board = this.context.project && copyClips(this.#plain(), this.ids);
    if (!board) return;
    saveClipBoard(board);
    this.clipBoard = board;
    notify(`Copied ${describeItems(board.clips.length, board.phrases?.length ?? 0)}`, "info");
  };

  /** Adds the clips and phrases, with any spellings the phrases' words came with */
  #place(result: Pasted | { error: string }, spellings?: Record<string, string>) {
    const project = this.context.project;
    if (!project) return;
    if ("error" in result) {
      notify(result.error, "warning");
      return;
    }
    this.selectedIds = [
      ...addClips(project, result.placement),
      ...addPhrases(project, result.phrases, spellings),
    ];
    this.context.commit();
  }

  /** At the playhead, with the top clip on the picked layer and phrase on the picked track */
  paste = () => {
    const { project, currentFrame } = this.context;
    const board = this.clipBoard;
    if (!project || !board) return;
    const layer = project.layers.findIndex((l) => l.id === this.activeLayerId);
    const track = project.lyrics.findIndex((t) => t.id === this.activeTrackId);
    const at = { layer: Math.max(0, layer), track: Math.max(0, track), frame: currentFrame };
    this.#place(placeBoard(project, board, at), board.spellings);
  };

  duplicate = () => {
    if (this.context.project) this.#place(duplicateClips(this.#plain(), this.ids));
  };

  /** Starts or ends each selected clip at the playhead, and says about any that can't */
  align = (edge: Edge) => {
    const { project, currentFrame } = this.context;
    if (!project || this.ids.length === 0) return;
    const result = alignToFrame(
      project.layers,
      this.ids,
      currentFrame,
      edge,
      project.step_time_ms,
    );
    if (result.moved > 0) this.context.commit();
    if (result.tooShort || result.blocked) notify(describeAligned(result, edge), "warning");
  };

  delete = () => {
    const project = this.context.project;
    if (!project) return;
    removeClips(project, this.ids);
    removePhrases(project, this.ids);
    this.selectedIds = [];
    this.context.commit();
  };
}
