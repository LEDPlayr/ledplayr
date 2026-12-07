import type { Scene, SequenceMeta } from "#lib/client/index.js";

import { bakeProject } from "#lib/bake.js";
import {
  getLayout,
  getProject,
  getSequenceMeta,
  listScenes,
  listSequences,
} from "#lib/client/index.js";
import { indexLayout } from "#lib/layout.js";
import { normalizeProject } from "#lib/sequenceProject.js";

/** Sequences that may not match the layout any more */
export async function outOfDateSequences(): Promise<SequenceMeta[]> {
  const { data: names = [] } = await listSequences();
  const all = await Promise.all(
    names.map(async (filename) => (await getSequenceMeta({ path: { filename } })).data),
  );
  return all.filter((s) => s !== undefined).filter((s) => s.out_of_date);
}

/** Bake a sequence from its project again, using the layout as it is now */
export async function rebake(
  sequence: SequenceMeta,
  onProgress: (fraction: number) => void,
): Promise<{ error?: string }> {
  if (!sequence.source_project) return { error: "It wasn't made from a project" };

  const { data: project } = await getProject({ path: { name: sequence.source_project } });
  if (!project) return { error: `The project "${sequence.source_project}" doesn't exist` };
  const { data: layout, error } = await getLayout();
  if (!layout) return { error: error?.error ?? "The layout couldn't be loaded" };
  const { data: scenes = [] } = await listScenes();

  const scenesByName: Record<string, Scene> = Object.fromEntries(
    scenes.map((s) => [s.name, s]),
  );
  return bakeProject(
    normalizeProject(project),
    indexLayout(layout),
    scenesByName,
    sequence.name,
    onProgress,
  );
}
