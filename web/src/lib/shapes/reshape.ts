import type { Controller, Model, Submodel } from "#lib/client/index.js";
import type { Shape } from "#lib/shapes/shape.js";

import { generate, shapeOf } from "#lib/shapes/shape.js";

interface Reshaped {
  model: Model;
  /** Submodels that won't cover the same lights as before */
  affected: Submodel[];
}

/** Whether light 5, or strand 2, is still in the same part of the model */
function sameOrder(a: Shape, b: Shape): boolean {
  return (
    a.winding.type === b.winding.type &&
    a.fromTop === b.fromTop &&
    a.clockwise === b.clockwise &&
    a.alternate === b.alternate
  );
}

/** The first light in each strand */
function strandStarts(strands: number[]): number[] {
  let next = 0;
  return strands.map((count) => (next += count) - count);
}

/**
 * Generate a model's lights again from new settings. Submodels keep the lights
 * and strands that still exist, even if that leaves them empty, as groups and
 * projects may be using them.
 */
export function reshapeModel(model: Model, shape: Shape): Reshaped {
  const { nodes, strands } = generate(shape);
  const before = shapeOf(model);
  const ordered = !before || sameOrder(before, shape);
  const sameStrands =
    strands.length === model.strands.length && strands.every((s, i) => s === model.strands[i]);

  // Lights stay in the same strand, unless the strands now mean something else
  const byStrand = before?.winding.type === shape.winding.type;
  const oldStarts = strandStarts(model.strands);
  const newStarts = strandStarts(strands);

  const affected: Submodel[] = [];
  const submodels = model.submodels.map((submodel): Submodel => {
    if ("strands" in submodel) {
      const kept = submodel.strands.filter((s) => s < strands.length);
      const same = before ? ordered : sameStrands;
      if (!same || kept.length < submodel.strands.length) affected.push(submodel);
      return { ...submodel, strands: kept };
    }

    let same = ordered;
    const kept = submodel.nodes.flatMap((node) => {
      if (!byStrand) return node < nodes.length ? [node] : [];
      const strand = oldStarts.findLastIndex((start) => start <= node);
      const offset = node - oldStarts[strand];
      if (strands[strand] !== model.strands[strand]) same = false;
      return offset < (strands[strand] ?? 0) ? [newStarts[strand] + offset] : [];
    });
    if (!same || kept.length < submodel.nodes.length) affected.push(submodel);
    return { ...submodel, nodes: kept };
  });

  return { model: { ...model, shape: { ...shape }, nodes, strands, submodels }, affected };
}

/** Whether only part of a model is wired to a controller */
export function isWiredInParts({ wiring }: Controller, modelId: string): boolean {
  return wiring.some((w) => "model_id" in w && w.model_id === modelId && w.range);
}

/** Take lights that no longer exist off a controller */
export function trimWiring(
  controller: Controller,
  modelId: string,
  lights: number,
): Controller {
  if (!isWiredInParts(controller, modelId)) return controller;
  const wiring = controller.wiring.flatMap((w) => {
    if (!("model_id" in w) || w.model_id !== modelId || !w.range) return [w];
    const { start } = w.range;
    const count = Math.min(w.range.count, lights - start);
    return count > 0 ? [{ ...w, range: { start, count } }] : [];
  });
  return { ...controller, wiring };
}
