import type { Baked } from "#lib/bake.js";
import type { Scene, SequenceMeta } from "#lib/client/index.js";

import { bakeProject } from "#lib/bake.js";
import { chapterFilenames, chapters } from "#lib/chapters.js";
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

/**
 * Bake a sequence from its project again, using the layout as it is now. A chapter's
 * sequence bakes the whole project, with all of its chapters.
 */
export async function rebake(
  sequence: SequenceMeta,
  onProgress: (fraction: number) => void,
): Promise<Baked> {
  const failed = (error: string): Baked => ({ error, chapters: 0, sequences: [] });
  if (!sequence.source_project) return failed("It wasn't made from a project");

  const { data: raw } = await getProject({ path: { name: sequence.source_project } });
  if (!raw) return failed(`The project "${sequence.source_project}" doesn't exist`);
  const project = normalizeProject(raw);
  const { data: layout, error } = await getLayout();
  if (!layout) return failed(error?.error ?? "The layout couldn't be loaded");
  const { data: scenes = [] } = await listScenes();

  const scenesByName: Record<string, Scene> = Object.fromEntries(
    scenes.map((s) => [s.name, s]),
  );
  const isChapter = chapterFilenames(project.name, chapters(project)).includes(sequence.name);
  return bakeProject(
    project,
    indexLayout(layout),
    scenesByName,
    isChapter ? `${project.name}.fseq` : sequence.name,
    onProgress,
  );
}
