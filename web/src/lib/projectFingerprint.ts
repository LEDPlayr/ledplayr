/**
 * A project's fingerprint: the same for the same project, and different once anything
 * that's baked into its sequence changes. The editor keeps it in the project as it saves,
 * and bakes with it, so the list of projects can tell which ones need baking again.
 */
import type { SequenceProject } from "#lib/sequenceProject.js";

/** What doesn't change how a project bakes: what it's called, which version of the
 * format it's saved in, how long the list of projects says it is, and the fingerprint */
const LEFT_OUT = new Set(["name", "version", "duration_frames", "fingerprint"]);

/** JSON with every object's keys in order, so the same project is always the same text */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v ?? null)).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

/** cyrb53: a 53-bit hash of some text, not cryptographic. `crypto.subtle` would do, but
 * it's only there over HTTPS, and LEDPlayr's usually reached over plain HTTP. */
function hash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

export function projectFingerprint(project: SequenceProject): string {
  const kept = Object.fromEntries(Object.entries(project).filter(([k]) => !LEFT_OUT.has(k)));
  return hash(canonical(kept));
}
