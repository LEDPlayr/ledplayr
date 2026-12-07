# Audio Clips — Implementation Plan

## Background

Today a `SequenceProject` has exactly one `audio_track: string | null` — a single
whole-project audio file, set only via a select added to the editor's Playback panel.
Live preview and baking both key off that one field, and there's a known bug: the
`<audio>` element that should play it back during preview doesn't reliably play.

This plan replaces the single track with **audio clips on a dedicated timeline lane** —
cut a longer file down, place multiple clips end-to-end, see a waveform while you do
it — while keeping the *baked* output exactly as simple as it is today: one physical
audio file per sequence, because that's all the real hardware player
(`src/player.rs:245`, `Sequence.audio_track: Option<String>`) understands. Multi-clip
editing is purely an editor-time convenience; baking always collapses it back down to
one file, the same way `bakeProject` already renders every visual frame client-side
rather than asking the backend to understand effects.

This plan was reached through a design discussion (see conversation history) that
settled the following decisions, which every milestone below assumes as given:

- **Clips never overlap.** One audio lane, clips butt up against each other or leave
  gaps (silence) — no mixing, no simultaneous playback of two clips. This matches "cut
  and stitch" and the hardware's one-file reality; it keeps both the preview engine and
  the bake-time mixdown simple.
- **Waveform, not a live spectrum visualizer.** Each clip on the timeline shows a
  static amplitude waveform (for placing/trimming by ear-adjacent sight), computed once
  per referenced file and cached. A live bass/mid/treble visualizer during playback is
  explicitly out of scope for this pass (see below).
- **No time-stretching.** A clip has a placement (`start_frame`/`length_frames`) and a
  trim in-point into its source file (`source_offset_seconds`); playback speed is
  always 1×. This mirrors the earlier decision to skip `speed` on audio clips.
- **The silent-playback bug is fixed as a side effect of this work**, not chased in
  isolation first — the playback engine changes shape here anyway (single clip →
  clip-aware `<audio>` src-swapping), so the old single-track sync effect is being
  replaced, not patched.
- **No migrations.** `audio_track: string | null` is replaced outright by
  `audio_clips: AudioClip[]`. Existing projects get a **best-effort, load-time**
  normalization (not a migration script): if the raw loaded JSON has an `audio_track`
  string and no `audio_clips`, synthesize one clip covering the whole file from frame 0.
  This is the same kind of defensive, tolerate-legacy-shape handling
  `summarize_project` already does for missing fields — not a backward-compatibility
  shim that needs maintaining going forward.

## Guiding principles

1. **Decode once, reuse everywhere.** Waveform rendering, per-clip envelope analysis,
   and bake-time mixdown all need the same decoded PCM for a given file. One
   filename-keyed decode cache (Milestone 1) backs all three, rather than three
   independent `decodeAudioData` call sites.
2. **The compositor's `AudioEnvelope` interface doesn't change.** Effects already
   consume `bass`/`mid`/`treble`/`beat` as flat per-frame arrays spanning the whole
   project. Multi-clip only changes *how* those arrays get built (splice each clip's
   own analysis into its slice of the array, zero elsewhere) — every effect that reads
   the envelope today needs zero changes.
3. **Baking stays backend-agnostic.** The backend's `Sequence`/baked-`.fseq` model
   already only knows one `audio_track` filename; nothing there changes. The mixdown
   (Milestone 5) produces a normal uploaded media file and hands its name to the
   existing bake call, exactly like today's single-track flow.

Do not start a milestone until the previous one's success criteria are met.

---

## Milestone 0 — Baseline check

**Goal:** Confirm the repo builds clean before touching anything.

**Success criteria:**
- `cargo build` succeeds with no new warnings.
- `cd web && pnpm run check` and `pnpm exec eslint .` report zero errors (today's clean
  baseline).

---

## Milestone 1 — Data model, legacy normalization, shared decode cache

**Goal:** `AudioClip[]` exists as a real type, old projects load without error, and a
single shared decode cache is in place for later milestones to build on. No UI change
yet.

### Tasks
1. In `web/src/lib/sequenceProject.ts`: remove `audio_track: string | null` from
   `SequenceProject`; add:
   ```ts
   export interface AudioClip {
     id: string;
     file: string;                   // media filename, served via /api/media/{file}
     start_frame: number;             // placement on the project timeline
     length_frames: number;
     source_offset_seconds: number;   // trim in-point within the source file
   }
   ```
   `SequenceProject.audio_clips: AudioClip[]`.
2. Add `normalizeProject(raw: unknown): SequenceProject` (same file): if `raw` has a
   truthy `audio_track` string and no `audio_clips` array, synthesize
   `[{ id: crypto.randomUUID(), file: raw.audio_track, start_frame: 0, length_frames:
   raw.duration_frames || 1, source_offset_seconds: 0 }]`; otherwise default
   `audio_clips` to `[]`. Replace the `data as unknown as SequenceProject` casts in
   `+page.svelte` and `popout/+page.svelte`'s `loadProject` with a call to this
   function.
3. Extend `totalFrames()` to also cover the furthest audio clip's end (`start_frame +
   length_frames`), the same way it already covers visual clip ends.
4. Add `activeAudioClip(project, frame): AudioClip | undefined` (first clip whose
   `[start_frame, start_frame + length_frames)` contains `frame`) — the shared lookup
   Milestones 2–4 all need.
5. New `web/src/lib/audioDecode.ts`: `decodeAudio(file: string): Promise<{ channelData:
   Float32Array; sampleRate: number }>`, memoized in a module-level `Map<string,
   Promise<...>>` keyed by filename (mono-mixed via the existing `mixToMono` logic
   lifted out of `audioEnvelope.ts` into this new shared module — `audioEnvelope.ts`
   imports it back rather than duplicating it).

### Success criteria
- `pnpm run check` passes with zero remaining references to `SequenceProject.audio_track`
  in `web/src` (`grep -rn "\.audio_track\b" web/src` returns nothing from project code;
  the *backend* `Sequence.audio_track` concept is unrelated and untouched).
- A hand-crafted legacy project document (`{ ..., audio_track: "foo.mp3",
  duration_frames: 400 }`, no `audio_clips`) passed through `normalizeProject` yields
  exactly one clip: `{ file: "foo.mp3", start_frame: 0, length_frames: 400,
  source_offset_seconds: 0 }` — verified via a small script/test, same style as prior
  milestones' script-based verification.
- Calling `decodeAudio` twice with the same filename returns the same in-flight/resolved
  promise (confirmed by reference equality or a call-count spy on `fetch`), proving the
  cache actually dedupes.

---

## Milestone 2 — Playback engine: clip-aware `<audio>` sync

**Goal:** Preview playback actually plays audio, following whichever clip covers the
current frame, and goes silent in gaps between clips.

**Depends on:** Milestone 1.

### Tasks
1. Replace the two `$effect`s in `+page.svelte` that sync a single `<audio>` element
   with logic that: finds `activeAudioClip(project, currentFrame)`; if it's different
   from the currently-loaded clip, sets `audioEl.src` to
   `/api/media/{encodeURIComponent(clip.file)}` and lets it load; sets `currentTime` to
   `clip.source_offset_seconds + (currentFrame - clip.start_frame) * step_time_ms /
   1000`, correcting drift the same >100ms-threshold way as today; pauses (or mutes) the
   element when no clip covers the current frame.
2. Mirror the same logic in `popout/+page.svelte`.
3. Investigate and fix the underlying reason today's single-track playback was silent
   (likely candidates: `play()` racing element `src`/metadata load, or the `<audio>`
   element's conditional `{#if project.audio_track}` mount never actually having fired
   with a real value before now) as part of this rewrite — this is the "fold the bug
   into the redesign" resolution agreed on.

### Success criteria
- Manual QA: a project with one audio clip plays audible sound in sync with the visual
  preview when Play is pressed, in both the main editor and the popout window.
- A project with two clips separated by a gap: preview is silent during the gap, then
  resumes the second clip's audio at the right frame, with no audible artifact from the
  first clip bleeding through.
- Scrubbing the timeline (changing `currentFrame` directly) updates the audio position
  to match, same as it does for the visual preview.
- `pnpm run check`/`eslint` pass.

---

## Milestone 3 — Timeline Audio lane: add, move, trim, waveform

**Goal:** A user can build up a project's audio from the Timeline UI: place clips,
move them, trim their edges, and see a waveform while doing it.

**Depends on:** Milestone 1 (Milestone 2 not required, but sensible to land first so
edits are audible immediately).

### Tasks
1. Add a dedicated Audio lane to `Timeline.svelte`, rendered above or below the
   reorderable visual-layer rows (visually distinct — not part of that reorderable
   list, since it isn't a `Layer`).
2. Clicking empty lane space opens a small picker (media filename from `listMedia()`)
   and places a new clip at that frame, default `length_frames` derived from the
   decoded file's duration (via Milestone 1's `decodeAudio`) clamped to the gap before
   the next clip (or end of lane).
3. Dragging a clip's body moves `start_frame`, clamped so it can't overlap a neighbor.
   Dragging an edge trims: adjusts `length_frames` and, for the left edge,
   `source_offset_seconds` and `start_frame` together so the trimmed-away audio is
   genuinely skipped rather than just visually shortened.
4. Waveform rendering: for each clip, compute downsampled min/max peak pairs from
   `decodeAudio(clip.file)`'s `channelData` (bucketed to the current `pxPerFrame` zoom
   level) and draw them on a `<canvas>` sized to the clip's on-screen width, redrawing
   on zoom change.
5. A delete affordance per clip (reusing the `Delete` component's confirm-click pattern
   used elsewhere in the Timeline).

### Success criteria
- From an empty project: adding two non-overlapping clips, then reordering by dragging
  one earlier, produces the expected new placement with no overlap allowed at any point
  during the drag (attempting to drag over a neighbor stops at the boundary, doesn't
  silently overlap).
- Trimming a clip's right edge shortens `length_frames` without changing
  `source_offset_seconds`; trimming the left edge changes both `start_frame` and
  `source_offset_seconds` together so the audible content shifts correctly (verified by
  ear against Milestone 2's playback).
- Each clip visibly renders a waveform distinct from a flat line for a real audio file,
  and the waveform redraws (not stretches blurrily) when the zoom slider changes.
- `pnpm run check`/`eslint` pass.

---

## Milestone 4 — Per-clip audio-reactive envelope splicing

**Goal:** Audio-reactive effects (VU bars, beat strobe, spectrum wash, etc.) read a
correct project-wide envelope built from every clip's own slice of audio, silent in
gaps — with zero changes to the effects themselves.

**Depends on:** Milestones 1, 3 (needs real clips to test against).

### Tasks
1. Replace the single-`loadAudioEnvelope(url, ...)` call in `+page.svelte`/
   `popout/+page.svelte` with a function (`web/src/lib/audioEnvelope.ts` or a thin
   wrapper) that: for each `AudioClip`, decodes its file (Milestone 1's cache),
   extracts the sample window covering `[source_offset_seconds, source_offset_seconds +
   length_frames * step_time_ms/1000)`, runs the existing pure `computeAudioEnvelope`
   over just that window for `length_frames` output frames, and splices the resulting
   `bass`/`mid`/`treble`/`beat` arrays into the right slice
   (`[clip.start_frame, clip.start_frame + clip.length_frames)`) of full
   project-length arrays initialized to zero (`emptyAudioEnvelope(totalFrames(project))`
   as the base to splice into).
2. No changes anywhere in `sequenceCompositor.ts` or any individual effect — they keep
   reading the same `AudioEnvelope` shape.

### Success criteria
- A project with a loud clip from frame 0–100 and silence from 100–200 (no second
  clip) shows a beat-strobe or VU-bar effect reacting during 0–100 and going flat/dark
  during 100–200 in the live preview.
- A project with two different audio clips back-to-back shows each section's
  audio-reactive effects responding to *that* clip's content (verified by using two
  audibly distinct test files — e.g. one bass-heavy, one not — and checking the bass
  band values differ appropriately across the boundary via a quick console/debug check
  or visually via a bass-driven effect).
- `pnpm run check`/`eslint` pass.

---

## Milestone 5 — Bake-time mixdown to a single audio file

**Goal:** Baking a multi-clip project produces one physical stitched audio file,
uploaded and referenced exactly like today's single-track bake.

**Depends on:** Milestones 1, 3.

### Tasks
1. In `web/src/lib/bake.ts`: before calling `bakeSequence`, if `project.audio_clips.length
   > 0`, render a mixdown: an `OfflineAudioContext` sized to `totalFrames(project) *
   step_time_ms / 1000` seconds, decode each clip via Milestone 1's cache, copy its
   trimmed sample range into the output buffer at its `start_frame`-derived sample
   offset (silence elsewhere by construction), render, encode to a WAV `Blob` (no
   third-party encoder needed — WAV is a header + raw PCM).
2. Upload the encoded mixdown via the existing media-upload endpoint
   (`fileUpload`/`uploadFiles`-equivalent already used by the Sequences page) under a
   deterministic name (e.g. `{project.name}.mixdown.wav`) so re-baking overwrites
   rather than accumulating files.
3. Pass that filename as the bake call's `audio_track`, same field/shape as today.
4. If `audio_clips` is empty, bake with no audio track, same as today's "no
   `audio_track`" path.

### Success criteria
- Baking a project with two stitched clips (with a silent gap between them) produces a
  playable `.fseq` whose linked audio file, played back, contains both clips at the
  right times with silence in between — verified by downloading/playing the generated
  mixdown media file directly.
- Baking a project with zero audio clips behaves exactly as before: no `audio_track` on
  the resulting sequence, no mixdown file created.
- Re-baking the same project doesn't leave orphaned `mixdown` files behind (the
  deterministic filename overwrites).
- `pnpm run check`/`eslint` pass.

---

## Milestone 6 — Project listing: reflect audio clips, not a single track

**Goal:** The Sequence Editor project-listing cards show something meaningful for
multi-clip audio instead of a single stale filename.

**Depends on:** Milestone 1 (data shape only; independent of 2-5).

### Tasks
1. In `src/models.rs`/`src/web/projects.rs`: replace `ProjectSummary.audio_track:
   Option<String>` with something that reflects the new shape — e.g. `audio_clip_count:
   usize`, computed the same tolerant way `layer_count` already is (`.get("audio_clips")
   .and_then(Value::as_array).map(Vec::len).unwrap_or(0)`).
2. Regenerate `openapi.json` and the TS client.
3. Update `sequences/projects/+page.svelte`'s card metadata row: "No audio" / "1 audio
   clip" / "N audio clips" instead of a filename.

### Success criteria
- A project with 3 audio clips shows "3 audio clips" on its listing card; a project
  with zero shows "No audio".
- A legacy project (still holding raw `audio_track` on disk, not yet re-saved through
  Milestone 1's normalization) still summarizes sanely — `summarize_project` treats a
  present `audio_track` string with no `audio_clips` array as a count of 1, matching
  what `normalizeProject` would synthesize client-side.
- `cargo build`, `pnpm run check`, `pnpm exec eslint .` all pass.

---

## Milestone 7 — End-to-end verification and cleanup

**Goal:** The whole feature works together on a real project, and nothing dead is left
behind.

**Depends on:** Milestones 1-6.

### Tasks
1. Manual QA pass: build a project with 3+ audio clips (some with trimmed in/out
   points, at least one gap), exercise add/move/trim in the Timeline, confirm live
   preview audio and audio-reactive effects behave correctly through the whole
   timeline, bake it, and confirm the baked `.fseq` + mixdown file match the preview.
2. Grep the codebase for leftover references to the removed single-track concept
   (`audio_track` on `SequenceProject`/project JSON specifically — not the unrelated
   backend `Sequence.audio_track`) and delete anything dangling.
3. Final full-repo checks.

### Success criteria
- The manual QA scenario in task 1 behaves correctly end-to-end.
- `grep -rn "project.*audio_track\|audio_track.*project"` (or a manual read-through of
  every remaining `audio_track` hit) confirms every surviving reference is the
  unrelated backend `Sequence`/baked-`.fseq` concept, not a leftover project-level
  single-track field.
- `cargo build`, `pnpm run check`, and `pnpm exec eslint .` all pass with no new issues
  beyond the Milestone 0 baseline.

---

## Explicitly out of scope

- A live bass/mid/treble spectrum visualizer during playback — the waveform (Milestone
  3) is static/editing-focused; a real-time visualizer is a separate, later feature that
  would reuse the same envelope data Milestone 4 already produces.
- Overlapping/mixed audio clips (simultaneous playback of two clips) — explicitly
  rejected in favor of a single non-overlapping lane.
- Time-stretching or per-clip playback speed.
- Any migration path for existing project files — per the no-migrations decision,
  legacy single-track projects are normalized best-effort at load time, not migrated on
  disk.
