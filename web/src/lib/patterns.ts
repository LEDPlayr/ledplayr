import type { Pattern, Sequence } from "#lib/client/index.js";
import type { LayoutIndex } from "#lib/layout.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { get } from "svelte/store";

import { getTestPattern } from "#lib/client/index.js";
import { targetNodeSets } from "#lib/sequenceCompositor.js";
import { isEffect2D, isEffect3D, isImported } from "#lib/sequenceProject.js";
import { patterns } from "#lib/stores.js";

const loading = new Map<string, Promise<void>>();

function patternName(sequence: Sequence): Pattern | undefined {
  if ("pattern" in sequence) return sequence.pattern;
  if ("moving_pattern" in sequence) return sequence.moving_pattern;
  return undefined;
}

/** Patterns are gradients worked out by the server. Fetch one into the
 * `patterns` store, unless it's already there or isn't needed. */
export async function loadPattern(sequence: Sequence, length: number): Promise<void> {
  const name = patternName(sequence);
  const key = `${name}@${length}`;
  if (!name || length === 0 || get(patterns)[key]) return;

  let request = loading.get(key);
  if (!request) {
    request = getTestPattern({ body: { pattern: name }, query: { length } })
      .then(({ data }) => {
        if (data) patterns.update((p) => ({ ...p, [key]: data }));
      })
      .finally(() => loading.delete(key));
    loading.set(key, request);
  }
  await request;
}

/** Fetch every pattern a project needs, for the lengths of what it's used on */
export async function loadProjectPatterns(
  project: SequenceProject,
  index: LayoutIndex,
): Promise<void> {
  const needed = project.layers.flatMap((layer) => {
    const lengths = targetNodeSets(index, layer.target).map((nodes) => nodes.length);
    return layer.clips.flatMap(({ effect }) =>
      isEffect2D(effect) || isEffect3D(effect) || isImported(effect)
        ? []
        : lengths.map((length) => loadPattern(effect, length)),
    );
  });
  await Promise.all(needed);
}
