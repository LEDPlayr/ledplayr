import type { SequenceProject } from "#lib/sequenceProject.js";

/**
 * Why `name` can't be used for a new project, if it can't. A project is saved under its
 * name, so another project with it would be overwritten.
 */
export function projectNameProblem(name: string, taken: string[]): string | undefined {
  const trimmed = name.trim();
  if (!trimmed) return "Give the project a name";
  // A dotted name would 404 against the SPA fallback route (src/web/files.rs::static_handler
  // treats any unmatched path containing '.' as a missing static asset)
  if (trimmed.includes(".")) return "A project's name can't have a dot in it";
  if (taken.includes(trimmed)) return `There's already a project called ${trimmed}`;
  return undefined;
}

/** A name for a copy of `name` that isn't taken: "Start copy", then "Start copy 2" */
export function copyName(name: string, taken: string[]): string {
  const base = `${name} copy`;
  if (!taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/**
 * A copy of a project, under another name. Its layers, clips and lyrics keep their ids,
 * which only have to be different from others in the same project, so faces still follow
 * the same lyrics track. Its bakes are its own, as they're named after it.
 */
export function duplicateProject<T extends Pick<SequenceProject, "name">>(
  project: T,
  name: string,
): T {
  return { ...structuredClone(project), name: name.trim() };
}
