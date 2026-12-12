import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The decoder in `static/draco` has to match the three it's used with */
describe("the Draco decoder", () => {
  it.each(["draco_wasm_wrapper.js", "draco_decoder.wasm"])("%s is three's", (file) => {
    const ours = readFileSync(`static/draco/${file}`);
    const threes = readFileSync(`node_modules/three/examples/jsm/libs/draco/gltf/${file}`);
    expect(ours.equals(threes), `copy it again from three's examples/jsm/libs/draco/gltf`).toBe(
      true,
    );
  });
});
