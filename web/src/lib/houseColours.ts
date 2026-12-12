import type { Material, Object3D } from "three";

import { Mesh } from "three";

/**
 * The house scan's textures used to be linear values that three read as sRGB, so the
 * house was shown darker and with more contrast than the photos. gltf-transform corrects
 * them to sRGB, which is accurate but looks washed out next to the lights. This decodes
 * the colours once more, after the texture is read, so a corrected scan looks as before.
 */
export function deepenColours(scene: Object3D) {
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const materials: Material[] = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of materials) deepen(m);
  });
}

export const DEEPEN = "diffuseColor.rgb = sRGBTransferEOTF(vec4(diffuseColor.rgb, 1.0)).rgb;";

function deepen(m: Material) {
  if (m.userData.deepened) return;
  m.userData.deepened = true;
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>\n${DEEPEN}`,
    );
  };
  m.customProgramCacheKey = () => "deepened";
  m.needsUpdate = true;
}
