import type { Group, GroupMember, Layout, Model, Submodel } from "#lib/client/index.js";

import { Euler, Vector3 } from "three";

import { getLayout, saveLayout } from "#lib/client/index.js";
import { notify } from "#lib/utils.js";

/** A light's position in the show, in metres. */
export interface DisplayNode {
  x: number;
  y: number;
  z: number;
  /** Index among every light in the show, in layout order - the same order
   * as `composite()`'s output and a baked sequence's frames. It's only
   * meaningful for one version of the layout, so never save it. */
  node: number;
  /** Index among every strand in the show, in layout order. Like `node`, never save it. */
  strand: number;
}

interface IndexedModel {
  model: Model;
  /** `node` of the model's first light */
  start: number;
  nodes: DisplayNode[];
}

/** A layout with everything looked up by ID and lights placed in the show. */
export interface LayoutIndex {
  layout: Layout;
  nodes: DisplayNode[];
  models: Map<string, IndexedModel>;
  groups: Map<string, Group>;
}

function placedNodes({ nodes, placement }: Model): Vector3[] {
  const position = new Vector3(...placement.position);
  const rotation = new Euler(...placement.rotation, "XYZ");
  return nodes.map(([x, y, z]) => new Vector3(x, y, z).applyEuler(rotation).add(position));
}

/** How far each light is from the same one in another version of a model */
export function distancesBetween(a: Model, b: Model): number[] {
  const to = placedNodes(b);
  return placedNodes(a)
    .slice(0, to.length)
    .map((p, i) => p.distanceTo(to[i]));
}

/** Which of its strands each of a model's lights is on. A model whose strands don't add
 * up is one strand. */
export function strandOfEachLight(model: Model): number[] {
  const counts =
    model.strands.reduce((sum, c) => sum + c, 0) === model.nodes.length
      ? model.strands
      : [model.nodes.length];
  return counts.flatMap((count, i) => Array<number>(count).fill(i));
}

export function indexLayout(layout: Layout): LayoutIndex {
  const nodes: DisplayNode[] = [];
  const models = new Map<string, IndexedModel>();

  let strands = 0;
  for (const model of layout.models) {
    const start = nodes.length;
    const own = strandOfEachLight(model);
    const strandOf = own.map((s) => strands + s);
    strands += (own.at(-1) ?? -1) + 1;
    const placed = placedNodes(model).map(({ x, y, z }, i) => ({
      x,
      y,
      z,
      node: start + i,
      strand: strandOf[i],
    }));

    for (const n of placed) nodes.push(n);
    models.set(model.id, { model, start, nodes: placed });
  }

  return { layout, nodes, models, groups: new Map(layout.groups.map((g) => [g.id, g])) };
}

export function modelOfNode(index: LayoutIndex, { node }: DisplayNode): Model | undefined {
  for (const { model, start, nodes } of index.models.values()) {
    if (node >= start && node < start + nodes.length) return model;
  }
  return undefined;
}

/** The indices within its model that a submodel covers, in data order. */
export function submodelNodes(model: Model, submodel: Submodel): number[] {
  if ("nodes" in submodel) {
    return [...submodel.nodes].sort((a, b) => a - b);
  }

  const wanted = new Set(submodel.strands);
  let start = 0;
  return model.strands.flatMap((count, strand) => {
    const first = start;
    start += count;
    return wanted.has(strand) ? Array.from({ length: count }, (_, i) => first + i) : [];
  });
}

/** The strands that have at least one of some lights in them */
export function strandsWith(model: Model, nodes: Iterable<number>): number[] {
  const wanted = new Set(nodes);
  return model.strands
    .map((_, strand) => strand)
    .filter((strand) =>
      submodelNodes(model, { id: "", name: "", strands: [strand] }).some((n) => wanted.has(n)),
    );
}

export interface ResolvedMember {
  model: IndexedModel;
  nodes: DisplayNode[];
}

/** Look up a model or submodel, or `undefined` if it no longer exists. */
export function resolveMember(
  index: LayoutIndex,
  modelId: string,
  submodelId?: string,
): ResolvedMember | undefined {
  const model = index.models.get(modelId);
  if (!model) return undefined;
  if (submodelId === undefined) return { model, nodes: model.nodes };

  const submodel = model.model.submodels.find((s) => s.id === submodelId);
  if (!submodel) return undefined;
  return { model, nodes: submodelNodes(model.model, submodel).map((i) => model.nodes[i]) };
}

export function resolveGroup(index: LayoutIndex, groupId: string): ResolvedMember[] {
  const members = index.groups.get(groupId)?.members ?? [];
  return members
    .map((m) =>
      resolveMember(index, m.model_id, m.kind === "submodel" ? m.submodel_id : undefined),
    )
    .filter((m) => m !== undefined);
}

/** A name for a model or submodel, for showing to the user. */
export function memberName(layout: Layout, member: GroupMember): string {
  const model = layout.models.find((m) => m.id === member.model_id);
  if (!model) return "(deleted)";
  if (member.kind === "model") return model.name;
  const submodel = model.submodels.find((s) => s.id === member.submodel_id);
  return `${model.name} / ${submodel?.name ?? "(deleted)"}`;
}

export async function loadLayout(): Promise<Layout | undefined> {
  const { data, error } = await getLayout();
  if (error) {
    notify(`${error.error}`, "error");
  }
  return data;
}

/**
 * Change the layout and save it, returning the saved version. On failure the
 * user is told, nothing changes, and `undefined` is returned.
 */
export async function updateLayout(
  layout: Layout,
  change: (draft: Layout) => void,
): Promise<Layout | undefined> {
  const draft = structuredClone(layout);
  change(draft);

  const { data, error } = await saveLayout({ body: draft });
  if (error) {
    notify(`${error.error}`, "error");
  }
  return data;
}
