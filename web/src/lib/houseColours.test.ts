import { Group, Mesh, MeshStandardMaterial } from "three";
import { describe, expect, it } from "vitest";

import { GAMMA, useGamma } from "#lib/houseColours.js";

describe("useGamma", () => {
  it("raises the house's colours to the gamma, after its texture", () => {
    const material = new MeshStandardMaterial();
    const gamma = { value: 2.2 };
    useGamma(new Group().add(new Mesh(undefined, material)), gamma);
    const shader = {
      uniforms: {} as Record<string, unknown>,
      fragmentShader: "a\nvoid main() {\n#include <map_fragment>\nb",
    };
    material.onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).toBe(
      `a\nuniform float houseGamma;\nvoid main() {\n#include <map_fragment>\n${GAMMA}\nb`,
    );
    expect(shader.uniforms.houseGamma).toBe(gamma);
  });
});
