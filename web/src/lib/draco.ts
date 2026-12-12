import { useDraco } from "@threlte/extras";

/**
 * Where the Draco decoder is served from: a copy of three's, in `static/draco`.
 * threlte's default is Google's CDN, which a Pi without internet can't reach.
 */
export const DRACO_PATH = "/draco/";

/** Decodes Draco-compressed meshes, such as a house made smaller with gltf-transform */
export const dracoLoader = () => useDraco(DRACO_PATH);
