/**
 * Calling LEDPlayr's API from a page: saying what went wrong in one way, and loading the
 * lists that several pages show. See docs/internals/StyleGuide.md, "Errors".
 */
import {
  getLayout,
  listMedia,
  listMeshes,
  listPlaylists,
  listScenes,
  listSequences,
} from "#lib/client/index.js";
import { notify } from "#lib/utils.js";

/** What a call to the generated client gives back */
interface Result<T> {
  data?: T;
  error?: unknown;
}

/** What went wrong, in words: the API's own message if it gave one */
export function message(error: unknown): string {
  if (typeof error === "string" && error) return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "error" in error) {
    const said = (error as { error?: unknown }).error;
    if (typeof said === "string" && said) return said;
  }
  return "LEDPlayr didn't say why";
}

/** How long a problem stays on screen, long enough to read why */
const ERROR_MS = 8000;

/** Says "Couldn't `what`: why", such as "Couldn't load the camera views: …" */
export function failed(what: string, error: unknown, ms = ERROR_MS) {
  notify(`Couldn't ${what}: ${message(error)}`, "error", ms);
}

/**
 * The data a call read, or `undefined` once it's said what went wrong. `what` finishes
 * "Couldn't …", such as "load the camera views".
 */
export function got<T>(result: Result<T>, what: string): T | undefined {
  if (result.error !== undefined && result.error !== null) {
    failed(what, result.error);
    return undefined;
  }
  return result.data;
}

/**
 * Whether a change worked, once it's said what went wrong if it didn't. `what` finishes
 * "Couldn't …", such as "delete Santa".
 */
export function done(result: Result<unknown>, what: string, ms?: number): boolean {
  if (result.error !== undefined && result.error !== null) {
    failed(what, result.error, ms);
    return false;
  }
  return true;
}

// The lists several pages show, each loaded one way. `undefined` if it couldn't be.

export const loadLayout = async () => got(await getLayout(), "load the layout");
export const loadMeshes = async () => got(await listMeshes(), "load the 3D models");
export const loadScenes = async () => got(await listScenes(), "load the camera views");
export const loadPlaylists = async () => got(await listPlaylists(), "load the playlists");
export const loadSequences = async () => got(await listSequences(), "load the sequences");
export const loadAudio = async () => got(await listMedia(), "load the audio");
