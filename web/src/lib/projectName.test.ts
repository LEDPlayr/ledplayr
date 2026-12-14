import { expect, test } from "vitest";

import { copyName, duplicateProject, projectNameProblem } from "#lib/projectName.js";

test("a project needs a name of its own, without a dot", () => {
  expect(projectNameProblem("New", ["Start"])).toBeUndefined();
  expect(projectNameProblem("  ", [])).toBe("Give the project a name");
  expect(projectNameProblem("v1.2", [])).toMatch(/dot/);
  expect(projectNameProblem(" Start ", ["Start"])).toMatch(/already a project called Start/);
});

test("a copy is offered a name that isn't taken", () => {
  expect(copyName("Start", ["Start"])).toBe("Start copy");
  expect(copyName("Start", ["Start", "Start copy", "Start copy 2"])).toBe("Start copy 3");
});

test("a duplicate is the same project under another name", () => {
  const original = {
    name: "Start",
    layers: [{ id: "l1", clips: [{ id: "c1", effect: { params: { lyrics: "t1" } } }] }],
    lyrics: [{ id: "t1" }],
  };
  const copy = duplicateProject(original, " Loop ");
  expect(copy).toEqual({ ...original, name: "Loop" });
  // Changing the copy leaves the original alone
  copy.layers[0].clips[0].id = "changed";
  expect(original.layers[0].clips[0].id).toBe("c1");
});
