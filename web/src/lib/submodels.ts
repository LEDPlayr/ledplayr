import type { Submodel } from "#lib/client/index.js";
import type { DisplayNode } from "#lib/displayMap.js";

/**
 * The submodel equivalent of `sequenceCompositor.ts`'s `nodesForModel`:
 * filters `displayNodes` down to just the ones whose `.node` is a member of
 * `submodel.nodes` - a free-form, possibly non-contiguous set, unlike a
 * whole model's arithmetic `(StartChannel-1)/3 .. +ChannelCount/3` range.
 * Preserves `displayNodes`' given order rather than `submodel.nodes`'
 * order, matching `nodesForModel`'s behavior.
 */
export function nodesForSubmodel(
  submodel: Submodel,
  displayNodes: DisplayNode[],
): DisplayNode[] {
  const nodeSet = new Set(submodel.nodes);
  return displayNodes.filter((n) => nodeSet.has(n.node));
}
