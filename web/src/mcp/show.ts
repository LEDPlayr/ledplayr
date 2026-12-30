/** Reading and changing what's on the LEDPlayr this is connected to */
import type { Color, Layout, Scene } from "#lib/client/index.js";
import type { LayoutIndex } from "#lib/layout.js";
import type { SequenceProject } from "#lib/sequenceProject.js";

import { get } from "svelte/store";

import { message } from "#lib/api.js";
import { decodeAudio, forgetAudio } from "#lib/audioDecode.js";
import { emptyAudioEnvelope, loadProjectAudioEnvelope } from "#lib/audioEnvelope.js";
import { encodeWav } from "#lib/audioMixdown.js";
import { chapterFilenames, chapters } from "#lib/chapters.js";
import {
  getLayout,
  getProject,
  getSequenceMeta,
  listMedia,
  listScenes,
  saveLayout,
  saveProject,
} from "#lib/client/index.js";
import { loadImportedFrames } from "#lib/importedFrames.js";
import { indexLayout } from "#lib/layout.js";
import { loadProjectPatterns } from "#lib/patterns.js";
import { picturesIn } from "#lib/pictureEffect.js";
import { projectFingerprint } from "#lib/projectFingerprint.js";
import { bakeSaved } from "#lib/rebake.js";
import { composite } from "#lib/sequenceCompositor.js";
import { normalizeProject, totalFrames } from "#lib/sequenceProject.js";
import { patterns } from "#lib/stores.js";
import { checkProject } from "./build.js";
import { inTurn } from "./jobs.js";
import { analyseSong, SONG_STEP_MS, withEnergy } from "./song.js";
import { findRhythm, hearWords } from "./songHelpers.js";

/** What a call read, or an error saying "Couldn't `what`: why" */
export function read<T>(result: { data?: T; error?: unknown }, what: string): T {
  if (result.error !== undefined || result.data === undefined) {
    throw new Error(`Couldn't ${what}: ${message(result.error)}`);
  }
  return result.data;
}

export const loadLayout = async () => read(await getLayout(), "load the layout");
export const loadScenes = async (): Promise<Scene[]> =>
  read(await listScenes(), "load the cameras");
export const loadIndex = async () => indexLayout(await loadLayout());

export async function loadProject(name: string): Promise<SequenceProject> {
  const project = normalizeProject(read(await getProject({ path: { name } }), `open ${name}`));
  // It's saved under this name, whatever it says inside
  project.name = name;
  return project;
}

export async function projectExists(name: string): Promise<boolean> {
  const result = await getProject({ path: { name } });
  if (result.response?.status === 404) return false;
  read(result, `look for ${name}`);
  return true;
}

/** Saves a project as the editor does, once it's been checked */
export async function storeProject(project: SequenceProject) {
  checkProject(project);
  const body = { ...project, duration_frames: totalFrames(project) };
  body.fingerprint = projectFingerprint(body);
  read(
    await saveProject({
      path: { name: project.name },
      body: body as unknown as Record<string, unknown>,
    }),
    `save ${project.name}`,
  );
}

/** Changes a project, saving it only if all of the change could be made */
export function changeProject<T>(
  name: string,
  change: (project: SequenceProject) => T | Promise<T>,
): Promise<T> {
  return inTurn(async () => {
    const project = await loadProject(name);
    const result = await change(project);
    await storeProject(project);
    return result;
  });
}

export function changeLayout<T>(change: (layout: Layout) => T): Promise<T> {
  return inTurn(async () => {
    const layout = await loadLayout();
    const result = change(layout);
    // Refused if somebody else has saved it since
    read(await saveLayout({ body: layout }), "save the layout");
    return result;
  });
}

/** How big each file was when it was decoded, to notice one that's been replaced */
const decodedSize = new Map<string, number>();

async function checkAudio(files: string[]) {
  if (files.length === 0) return;
  const media = read(await listMedia(), "list the audio");
  for (const file of files) {
    const found = media.find((m) => m.name === file);
    if (!found) throw new Error(`There's no audio called "${file}"`);
    if (decodedSize.get(file) !== found.bytes) forgetAudio(file);
    decodedSize.set(file, found.bytes);
  }
}

const audioFiles = (project: SequenceProject) => [
  ...new Set(project.audio_clips.map((c) => c.file)),
];

async function decode(file: string) {
  await checkAudio([file]);
  const sound = await decodeAudio(file);
  return { ...sound, duration: sound.channelData.length / sound.sampleRate };
}

export const lengthOf = async (file: string) => (await decode(file)).duration;

const asWav = async ({ channelData, sampleRate }: Awaited<ReturnType<typeof decode>>) =>
  new Uint8Array(await encodeWav(channelData, sampleRate).arrayBuffer());

/** A song's beats and sections, from the best of what's installed */
export async function studySong(file: string, useHelpers: boolean) {
  const sound = await decode(file);
  const frames = Math.max(1, Math.ceil((sound.duration * 1000) / SONG_STEP_MS));
  const envelope = await loadProjectAudioEnvelope(
    [{ id: "song", file, start_frame: 0, length_frames: frames, source_offset_seconds: 0 }],
    SONG_STEP_MS,
    frames,
  );
  const { result, by, problems } = useHelpers
    ? await findRhythm(await asWav(sound))
    : { problems: [] };
  const song = analyseSong(envelope, sound.duration, result);
  if (result?.sections) song.sections = withEnergy(envelope, result.sections);
  return {
    song,
    found_by: {
      beats: by ?? "LEDPlayr",
      downbeats: result?.downbeats ? by : "LEDPlayr, as a guess at bars of four",
      sections: result?.sections ? by : "LEDPlayr, from changes in the sound",
    },
    problems,
  };
}

export const transcribe = async (file: string, language?: string) =>
  hearWords(await asWav(await decode(file)), language);

function refusePictures(project: SequenceProject) {
  const pictures = picturesIn(project);
  if (pictures.length > 0) {
    throw new Error(
      `${project.name} shows pictures (${pictures.join(", ")}), which can only be drawn in the web app. Bake it there.`,
    );
  }
}

/** Something that draws any frame of a project, as the web app would */
export async function frameDrawer(project: SequenceProject, index: LayoutIndex) {
  refusePictures(project);
  await checkAudio(audioFiles(project));
  await loadProjectPatterns(project, index);
  await loadImportedFrames(project, index);
  const scenes = Object.fromEntries((await loadScenes()).map((s) => [s.name, s]));
  const count = totalFrames(project);
  const envelope =
    project.audio_clips.length > 0
      ? await loadProjectAudioEnvelope(project.audio_clips, project.step_time_ms, count)
      : emptyAudioEnvelope(count);
  return (frame: number): Color[] =>
    composite(project, index, scenes, get(patterns), frame, envelope);
}

/** Bakes a project, unless that would replace a sequence that isn't its own */
export async function bake(name: string) {
  const project = await loadProject(name);
  refusePictures(project);
  await checkAudio(audioFiles(project));
  const filenames = [
    `${project.name}.fseq`,
    ...chapterFilenames(project.name, chapters(project)),
  ];
  for (const filename of filenames) {
    const result = await getSequenceMeta({ path: { filename } });
    if (result.response?.status === 404) continue;
    const meta = read(result, `look for ${filename}`);
    if (meta.source_project !== project.name) {
      throw new Error(
        `There's already a sequence called ${filename} that wasn't baked from this project. Use another name for the project.`,
      );
    }
  }
  const baked = await bakeSaved(name, () => {});
  if (baked.error) throw new Error(`Couldn't bake ${name}: ${baked.error}`);
  return baked;
}
