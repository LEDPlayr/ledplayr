import type { Pattern } from "#lib/client/index.js";
import type { PatternParams } from "#lib/effects.js";
import type { LayoutIndex } from "#lib/layout.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { get } from "svelte/store";

import { getTestPattern } from "#lib/client/index.js";
import { targetNodeSets } from "#lib/sequenceCompositor.js";
import { patterns } from "#lib/stores.js";

const loading = new Map<string, Promise<void>>();

/** Patterns are gradients worked out by the server. Fetch one into the
 * `patterns` store, unless it's already there or isn't needed. */
export async function loadPattern(name: Pattern, length: number): Promise<void> {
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

/** The patterns a project shows, each once, at the lengths of what they're shown on */
export function patternsWanted(
  project: SequenceProject,
  index: LayoutIndex,
): { pattern: Pattern; length: number }[] {
  const wanted = new Map<string, { pattern: Pattern; length: number }>();
  for (const layer of project.layers) {
    const lengths = targetNodeSets(index, layer.target).map((nodes) => nodes.length);
    for (const { effect } of layer.clips) {
      if (effect.kind !== "effect" || effect.effect !== "pattern") continue;
      const { pattern, custom } = effect.params as unknown as PatternParams;
      if (custom) continue;
      for (const length of lengths) wanted.set(`${pattern}@${length}`, { pattern, length });
    }
  }
  return [...wanted.values()];
}

/** Fetch every pattern a project needs, for the lengths of what it's used on */
export async function loadProjectPatterns(
  project: SequenceProject,
  index: LayoutIndex,
): Promise<void> {
  await loadPatterns(patternsWanted(project, index));
}

export async function loadPatterns(wanted: { pattern: Pattern; length: number }[]) {
  await Promise.all(wanted.map(({ pattern, length }) => loadPattern(pattern, length)));
}
