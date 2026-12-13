import type { WebGLProgramParametersWithUniforms } from "three";

import { PointsMaterial } from "three";

/**
 * Draws lights bigger when they're closer, like `PointsMaterial`, but keeps
 * them between two sizes on the screen. Otherwise they disappear from far away,
 * and cover each other up close.
 */
export class LightMaterial extends PointsMaterial {
  /** In pixels */
  protected minSize = 3;
  protected maxSize = 10;

  override onBeforeCompile(shader: WebGLProgramParametersWithUniforms) {
    const [min, max] = [this.minSize, this.maxSize].map((size) =>
      (size * window.devicePixelRatio).toFixed(1),
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <logdepthbuf_vertex>",
      `gl_PointSize = clamp(gl_PointSize, ${min}, ${max});\n#include <logdepthbuf_vertex>`,
    );
  }

  override customProgramCacheKey() {
    return `light ${this.minSize} ${this.maxSize}`;
  }
}

/** For marking a light by drawing something larger behind it */
export class LightMarkerMaterial extends LightMaterial {
  protected override minSize = 9;
  protected override maxSize = 20;
}
