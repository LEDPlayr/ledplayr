import type { SequenceProject } from "#lib/sequenceProject.js";

import { describe, expect, it } from "vitest";

import { projectFingerprint } from "#lib/projectFingerprint.js";
import { normalizeProject } from "#lib/sequenceProject.js";

const project = (): SequenceProject =>
  normalizeProject({
    version: 3,
    name: "Show",
    step_time_ms: 25,
    duration_frames: 80,
    audio_clips: [
      {
        id: "a",
        file: "song.mp3",
        start_frame: 0,
        length_frames: 80,
        source_offset_seconds: 0,
      },
    ],
    lyrics: [],
    markers: [{ id: "m", name: "Loop", frame: 40, repeat: true }],
    layers: [
      {
        id: "l",
        name: "Roof",
        target: { kind: "all" },
        blend: "normal",
        opacity: 1,
        clips: [
          {
            id: "c",
            start_frame: 0,
            length_frames: 40,
            effect: { kind: "effect", effect: "solid", params: { color: "#ff0000" } },
          },
        ],
      },
    ],
  });

describe("projectFingerprint", () => {
  it("is the same for the same project, however its keys are ordered", () => {
    const p = project();
    const reordered = Object.fromEntries(Object.entries(p).reverse()) as SequenceProject;
    expect(projectFingerprint(reordered)).toBe(projectFingerprint(p));
  });

  it("is the same once it's been saved and opened again", () => {
    const p = project();
    const saved = { ...p, duration_frames: 120, fingerprint: projectFingerprint(p) };
    const reopened = normalizeProject(JSON.parse(JSON.stringify(saved)));
    expect(projectFingerprint(reopened)).toBe(projectFingerprint(p));
  });

  it("changes with anything that's baked", () => {
    const before = projectFingerprint(project());
    const changes: ((p: SequenceProject) => void)[] = [
      (p) => (p.layers[0].clips[0].start_frame = 1),
      (p) => (p.layers[0].opacity = 0.5),
      (p) => (p.audio_clips[0].source_offset_seconds = 1),
      (p) => (p.markers![0].repeat = false),
      (p) => (p.step_time_ms = 50),
      (p) => p.layers.pop(),
    ];
    for (const change of changes) {
      const p = project();
      change(p);
      expect(projectFingerprint(p)).not.toBe(before);
    }
  });

  it("but not with its name, or how long the list of projects says it is", () => {
    const p = project();
    const renamed = { ...project(), name: "Show 2", duration_frames: 999 };
    expect(projectFingerprint(renamed)).toBe(projectFingerprint(p));
  });
});
