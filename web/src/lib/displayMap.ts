/** A single node's real-world position, as placed by the xLights virtual display map. */
export interface DisplayNode {
  x: number;
  y: number;
  z: number;
  node: number;
}

/**
 * Parse the raw virtualdisplaymap CSV text (as returned by `getDisplay()`)
 * into a list of node positions, sorted by node index. Comment lines
 * (starting with `#`) and malformed lines (fewer than 6 comma-separated
 * fields) are skipped. World coordinates are scaled by 1/100 to match the
 * units used elsewhere in the 3D viewer.
 *
 * The CSV's 4th column is a 0-indexed *channel* number (each node/pixel
 * consumes 3 channels for RGB, so it advances by 3 per row) - not a node
 * index, and not 1-indexed like a model's `StartChannel`. Converted here
 * via `channel/3` so it lines up with the
 * node-index convention `nodeRange`/`nodesForModel`
 * (`sequenceCompositor.ts`) use to match a model's `(StartChannel-1)/3 ..
 * +ChannelCount/3` range against real display-map nodes. Leaving it as a
 * raw channel number made every model match only ~1/3 of its real nodes,
 * since the unconverted channel number advances 3x faster than the
 * node-index-scaled filter window is wide.
 */
export function parseDisplayMap(raw: string): DisplayNode[] {
  const ret: DisplayNode[] = [];

  for (const line of raw.split("\n")) {
    const sp = line.split(",");
    if (line.startsWith("#") || sp.length < 6) {
      continue;
    }

    const [x, y, z] = sp.slice(0, 3).map(parseFloat);
    const node = Math.floor(parseInt(sp[3]) / 3);
    ret.push({ x: x / 100, y: y / 100, z: z / 100, node });
  }

  return ret.sort((a, b) => a.node - b.node);
}
