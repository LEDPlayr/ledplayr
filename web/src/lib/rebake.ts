import type { Baked } from "#lib/bake.js";
import type { Scene, SequenceMeta } from "#lib/client/index.js";

import { loadSequences, message } from "#lib/api.js";
import { bakeProject } from "#lib/bake.js";
import { chapterFilenames, chapters } from "#lib/chapters.js";
import { getLayout, getProject, listScenes } from "#lib/client/index.js";
import { indexLayout } from "#lib/layout.js";
import { normalizeProject } from "#lib/sequenceProject.js";

/** Sequences that may not match the layout any more */
export async function outOfDateSequences(): Promise<SequenceMeta[]> {
  const all = (await loadSequences()) ?? [];
  return all.filter((s) => s.out_of_date);
}

/** A bake that didn't happen, and why */
const failed = (error: string): Baked => ({ error, chapters: 0, sequences: [] });

/**
 * Bake a project as it was last saved, without opening it, using the layout as it is now.
 * Its sequence is `<name>.fseq`, unless it's said.
 */
export async function bakeSaved(
  name: string,
  onProgress: (fraction: number) => void,
  filename = `${name}.fseq`,
): Promise<Baked> {
  const { data: raw } = await getProject({ path: { name } });
  if (!raw) return failed(`The project "${name}" doesn't exist`);
  const project = normalizeProject(raw);
  const read = await getLayout();
  const layout = read.data;
  if (!layout) {
    return failed(
      `Couldn't load the layout: ${read.error ? message(read.error) : "it's empty"}`,
    );
  }
  const views = await listScenes();
  if (views.error) return failed(`Couldn't load the camera views: ${message(views.error)}`);
  const scenes = views.data ?? [];

  const scenesByName: Record<string, Scene> = Object.fromEntries(
    scenes.map((s) => [s.name, s]),
  );
  const isChapter = chapterFilenames(project.name, chapters(project)).includes(filename);
  return bakeProject(
    project,
    indexLayout(layout),
    scenesByName,
    isChapter ? `${project.name}.fseq` : filename,
    onProgress,
  );
}

/**
 * Bake a sequence from its project again, using the layout as it is now. A chapter's
 * sequence bakes the whole project, with all of its chapters.
 */
export async function rebake(
  sequence: SequenceMeta,
  onProgress: (fraction: number) => void,
): Promise<Baked> {
  if (!sequence.source_project) return failed("It wasn't made from a project");
  return bakeSaved(sequence.source_project, onProgress, sequence.name);
}
