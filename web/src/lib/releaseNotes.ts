/**
 * The release notes, from `release_notes.md` at the top of the repository, built into the
 * web app so they're the same as on GitHub.
 */

import type { Block } from "#lib/markdown.js";

import { parseMarkdown, plainText } from "#lib/markdown.js";
import notes from "../../../release_notes.md?raw";

export const RELEASE_NOTES: string = notes;

/** Where links within the repository go */
export const REPOSITORY = "https://github.com/LEDPlayr/ledplayr/blob/main";

export interface Release {
  /** Such as `v1.0.0` */
  version: string;
  id: string;
  /** As written, such as `13 December 2026` */
  date?: string;
  /** Not released yet, written as `Draft` in place of the date */
  draft: boolean;
  blocks: Block[];
}

const DATE = /^\d{1,2} \w+ \d{4}$/;

/**
 * Each release, as written: one for each second-level heading, with the date under it, or
 * `Draft` if it's not released yet
 */
export function releases(text: string): Release[] {
  const out: Release[] = [];
  for (const block of parseMarkdown(text)) {
    if (block.kind === "heading" && block.level === 2) {
      out.push({ version: plainText(block.children), id: block.id, draft: false, blocks: [] });
      continue;
    }
    const release = out.at(-1);
    if (!release) continue; // The title
    const text = block.kind === "paragraph" ? plainText(block.children) : "";
    const first = release.blocks.length === 0 && !release.date && !release.draft;
    if (first && DATE.test(text)) {
      release.date = text;
    } else if (first && text === "Draft") {
      release.draft = true;
    } else {
      release.blocks.push(block);
    }
  }
  return out;
}

/** Whether the running LEDPlayr, as `git describe` says, is this release */
export function isRunning(release: Release, running: string | undefined): boolean {
  return running === release.version;
}
