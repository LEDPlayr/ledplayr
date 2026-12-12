import type { Material, Object3D } from "three";

import { Mesh } from "three";

/** A gamma that can change after the house is loaded, without loading it again */
export interface Gamma {
  value: number;
}

export const GAMMA = "diffuseColor.rgb = pow(diffuseColor.rgb, vec3(houseGamma));";

/**
 * Raise the house's colours to a power, after its texture is read and before it's lit.
 * 1 shows them as they are, and more than 1 darkens the middle tones, leaving black and
 * white alone. A scan whose textures were linear but read as sRGB used to look as if it
 * had a gamma of 2.2, so correcting the textures needs 2.2 to look the same.
 */
export function useGamma(scene: Object3D, gamma: Gamma) {
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const materials: Material[] = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of materials) withGamma(m, gamma);
  });
}

function withGamma(m: Material, gamma: Gamma) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.houseGamma = gamma;
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", "uniform float houseGamma;\nvoid main() {")
      .replace("#include <map_fragment>", `#include <map_fragment>\n${GAMMA}`);
  };
  m.customProgramCacheKey = () => "house-gamma";
  m.needsUpdate = true;
}
