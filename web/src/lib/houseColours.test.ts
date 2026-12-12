import { Group, Mesh, MeshStandardMaterial, ShaderChunk } from "three";
import { describe, expect, it } from "vitest";

import { DEEPEN, deepenColours } from "#lib/houseColours.js";

describe("deepenColours", () => {
  it("decodes the house's colours once more, after its texture", () => {
    const material = new MeshStandardMaterial();
    const scene = new Group().add(new Mesh(undefined, material));
    deepenColours(scene);
    deepenColours(scene);
    const shader = { fragmentShader: "a\n#include <map_fragment>\nb" };
    material.onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).toBe(`a\n#include <map_fragment>\n${DEEPEN}\nb`);
  });

  it("uses a function three's shaders have", () => {
    expect(ShaderChunk.colorspace_pars_fragment).toContain("vec4 sRGBTransferEOTF(");
  });
});
