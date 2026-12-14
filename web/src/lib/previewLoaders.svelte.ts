/**
 * What a preview of a project fetches before it can draw it: patterns from the server,
 * frames of imported sequences, and pictures. Each is fetched again only when what it
 * needs changes, not on every edit, so dragging a clip doesn't ask the server for anything.
 */
import type { LayoutIndex } from "#lib/layout.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { untrack } from "svelte";

import { importedSpans, loadSpans } from "#lib/importedFrames.js";
import { loadPatterns, patternsWanted } from "#lib/patterns.js";
import { loadPictures, picturesIn } from "#lib/pictureEffect.js";

/** What each loader needs, as strings that only change when that does */
export function previewKeys(project: SequenceProject, index: LayoutIndex) {
  return {
    patterns: JSON.stringify(patternsWanted(project, index)),
    imported: JSON.stringify({
      spans: importedSpans(project),
      stepTimeMs: project.step_time_ms,
      revision: index.layout.revision,
    }),
    pictures: JSON.stringify(picturesIn(project).sort()),
  };
}

/** Fetches what a project shows as it changes. Called as a component starts. */
export function loadPreviewData(
  project: () => SequenceProject | undefined,
  index: () => LayoutIndex | undefined,
) {
  const keys = $derived.by(() => {
    const p = project();
    const i = index();
    return p && i ? previewKeys(p, i) : undefined;
  });
  const patterns = $derived(keys?.patterns);
  const imported = $derived(keys?.imported);
  const pictures = $derived(keys?.pictures);

  $effect(() => {
    if (patterns) void loadPatterns(JSON.parse(patterns));
  });

  $effect(() => {
    if (!imported) return;
    const { spans, stepTimeMs } = JSON.parse(imported);
    const i = untrack(index);
    if (i) void loadSpans(spans, stepTimeMs, i);
  });

  $effect(() => {
    if (pictures) void loadPictures(JSON.parse(pictures));
  });
}
