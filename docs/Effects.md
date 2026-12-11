# Sequencer Effects Expansion — Plan

This plan is done. The next one, which puts every effect in one list, is in
`docs/EffectList.md`.

## Background

The sequence editor currently supports two effect families:

- **1D effects** (`Solid`/`Chase`/`Pattern`/`MovingPattern`/`CustomPattern`) — operate on a flat per-model channel array.
- **2D effects** (`rain`/`puddles`/`fire`/`explosion`, in `web/src/lib/effects2d.ts`) — operate on node positions projected to normalized `(u, v)` coordinates via a saved camera `Scene` (`web/src/lib/projection.ts`), evaluated as a pure function of `(u, v, t, params)`.

That pure-function design is the single most important property of the current engine: any frame can be evaluated directly, with no replay of earlier frames. It's what makes timeline scrubbing and headless baking (`web/src/lib/bake.ts`, which just loops `composite()` frame 0..N in the same browser session used for live preview) both instant and trivially consistent between preview and baked output. Every decision below is filtered through "does this preserve that property," and where something doesn't fit cleanly (audio analysis, particle trails), the plan calls it out explicitly rather than papering over it.

This plan was scoped through a research/discussion pass (see conversation history) that considered the full breadth of xLights' effect library and narrowed it to what's a good fit for this architecture. Two things were explicitly considered and dropped:

- **Conway's Life** — the only effect idea that's genuinely iterative (each generation depends on the last) rather than closed-form. Not worth a one-off caching mechanism for a single effect; if ever wanted, treat as an isolated future addition, not something the rest of the architecture needs to accommodate.
- **Text/image/video-mapped effects** — need a font-rendering or media-decode asset pipeline that's orthogonal to the effects engine itself. Out of scope for this plan.

A true volumetric 3D pathway (effects sampling real `x,y,z` instead of camera-projected `u,v`) is included as a final, explicitly deferred milestone — worth doing, but a big enough surface (new clip-effect type union member, new param UI, new evaluation path) that it shouldn't block shipping the nearer-term work.

## Guiding principles

1. **Closed-form first.** Every new effect must be expressible as a pure function of its inputs at a given `t` (or, for particle effects, as a closed-form function of `t` per particle). No hidden iteration, no "must have seen frame N-1 to compute frame N."
2. **Reuse over duplication.** Three effects want a multi-stop color palette; three effects want deterministic particles with trails. Build those as shared primitives once, not three times.
3. **One runtime.** Live preview and bake both run client-side in the same browser session (confirmed via `bake.ts`) — there is no separate server-side/headless render path to keep in sync. Anything computed once (an audio envelope, a palette lookup table) is valid for both.
4. **Don't block on the stretch goal.** The 3D pathway is real and valuable but is milestone 5, after everything else ships.

Each milestone below lists concrete, checkable success criteria. Do not start the next milestone until the current one's criteria are met.

---

## Milestone 0 — Baseline

**Goal:** Confirm the repo is in a known-good state before starting.

**Success criteria:**
- `cargo build` succeeds with no new warnings.
- `cd web && pnpm run check` and `pnpm run lint` both pass clean.
- Existing 2D effects (`rain`/`puddles`/`fire`/`explosion`) still render correctly in the live preview and round-trip through a bake, as a regression baseline before touching shared code.

---

## Milestone 1 — Shared primitives

Everything downstream depends on these three pieces existing and being stable. This milestone has no user-visible new effects; it's pure infrastructure.

### 1.1 — Palette parameter type

**Design:** A reusable "palette" concept — an ordered list of color stops (each with a position in `[0,1]`, or evenly spaced if unpositioned) plus a lookup function that interpolates between adjacent stops given `t ∈ [0,1]`. This generalizes the existing internal `paletteLookup`/`FIRE_PALETTE` pattern in `effects2d.ts` from a hardcoded constant into a per-clip, user-editable parameter.

**Editor UI:** A gradient-stop editor component (add/remove/reorder stops, pick color per stop, drag position) usable anywhere a palette param is needed, rather than rebuilding color-pickers per effect.

**Consumers:** Plasma, Ripples, Spiral, and (optionally, as a palette-driven variant) Fire/Meteors/Fireworks.

**Success criteria:**
- A clip's params can specify a palette (ordered stops with color + position) and it round-trips correctly through save/load of a sequence project.
- The gradient-stop editor lets a user add, remove, reorder, and recolor stops, with the live preview updating immediately as stops change.
- A unit-level check of the lookup function confirms correct interpolation at stop boundaries and midpoints, and correct clamping outside `[0,1]`.
- The existing `fire` effect can be re-pointed at a palette param without any visual regression from its current hardcoded `FIRE_PALETTE` (proves the abstraction is a strict generalization, not a narrower replacement).

### 1.2 — Deterministic particle primitive

**Design:** A shared helper describing "a particle": a spawn time, an origin, a velocity/path descriptor (straight line, or parametrized curve for arcing fireworks), a per-particle seed (for reproducible per-particle jitter/color variation), and a trail length/decay. Given a pixel `(u, v)` and time `t`, the primitive answers "what is this pixel's brightness contribution from particle `i`," computed analytically (distance from point to the particle's path, offset by how long ago the head passed nearest) rather than by sampling many historical time steps per pixel.

**Spawn management:** A deterministic way to decide how many particles exist and their individual spawn parameters at a given `t` — e.g. `floor(t / spawnInterval)` buckets, each hashed (reusing the existing seeded `mulberry32`-style approach already used for noise seeding) into an origin/velocity/seed — so re-evaluating at any `t` reproduces the same particle set with no memory of prior frames.

**Success criteria:**
- The primitive can render a single straight-line particle with a visibly fading trail, confirmed in an isolated preview (e.g. a temporary test effect or the Meteors effect below).
- Re-evaluating the same clip at the same `t` from a cold state (no prior frames evaluated) produces pixel-identical output to evaluating it after scrubbing through preceding frames — proves there's no hidden state leaking in.
- Spawn timing is stable under scrubbing: jumping directly to frame 500 produces the same particle set as playing frames 0→500 sequentially and landing on 500.

### 1.3 — Audio envelope pipeline

**Design:** On project load (when `SequenceProject.audio_track` is set), decode the referenced audio file once via the Web Audio API (`decodeAudioData` / an offline audio context), run a straightforward FFT over a small number of frequency bands (e.g. bass/mid/treble), and produce one energy value per band per output frame, aligned to `project.step_time_ms`. Additionally compute a simple energy-flux beat/onset flag per frame (a basic thresholded rate-of-change on total energy — not a full adaptive-threshold beat tracker; that sophistication was explicitly deprioritized).

**Integration shape:** The resulting per-frame array(s) get passed into `composite()`/effect evaluation the same way `patterns: Record<string, Color[]>` is today — a precomputed lookup indexed by frame, not something effects compute themselves.

**Caching:** Computed once per project load/audio-track change, kept in memory for the session; not persisted into the project JSON (recompute-on-load is cheap relative to a full FFT pass and avoids a second source of truth to keep in sync with the audio file).

**Success criteria:**
- Loading a project with an `audio_track` produces a band-energy array and a beat-flag array whose length matches `totalFrames(project)`.
- Scrubbing/seeking the timeline shows envelope-driven values changing in sync with the actual audible playback position (spot-checked against a known track with an obvious beat and an obvious quiet/loud section).
- A project with no `audio_track` set skips this pipeline entirely with no errors (envelope-consuming effects fall back to a flat/neutral value, not a crash).
- Recomputing the envelope for the same audio file twice in the same session produces identical arrays (deterministic FFT, no reliance on real-time audio playback state).

---

## Milestone 2 — 2D noise-family effects

Each of these follows the existing `rain`/`puddles`/`fire`/`explosion` shape: a pure function of `(u, v, t, params)`, added to `effects2d.ts`, wired into the `effect` discriminated union in `sequenceProject.ts`, and dispatched in `evaluate2DClip`'s switch statement in `sequenceCompositor.ts`. Each needs a params interface and corresponding editor UI panel (mirroring however `RainParams`/`FireParams` etc. are currently exposed in the clip editor).

### 2.1 — Plasma / color wash
**Design:** Sum 2–3 sine/noise layers at different spatial frequencies and phase speeds, map the combined value through the Milestone 1.1 palette.
**Success criteria:** Visibly smooth, continuously animating color field with no hard edges/banding; palette swaps are reflected live; `speed` and spatial-frequency params visibly change the animation without needing a reload.

### 2.2 — Ripples
**Design:** Generalizes `explosion`'s ring-distance math to repeating rings. Support both a single fixed origin re-firing on an interval, and randomized "raindrop" spawns (new ripple every ~N ms at a hashed pseudo-random origin).
**Success criteria:** Multiple rings visibly overlap/interact without visual artifacts at ring boundaries; switching between fixed-origin and random-spawn modes works without a page reload; ring spawn timing is stable under scrubbing (same proof as particle primitive's spawn-timing criterion).

### 2.3 — Twinkle / snow
**Design:** High-frequency `noise3D(u*K, v*K, floor(t*rate))` thresholded by density — no per-node identity needed, stays a pure `(u,v,t)` function.
**Success criteria:** Flicker pattern changes every "generation" (per `rate`) rather than smoothly drifting; `density` visibly controls how much of the model is lit at any instant; no two adjacent generations look identical (rules out an off-by-one in the `floor(t*rate)` bucketing).

### 2.4 — Spiral / pinwheel
**Design:** `angle = atan2(v-0.5, u-0.5)`; spokes via `sin(angle * armCount + t * speed)`; optional radial falloff.
**Success criteria:** Arm count param visibly changes the number of spokes; rotation direction reverses correctly with a sign flip on `speed`; effect looks correct (spokes meet cleanly at center) regardless of the model's aspect ratio in `u,v` space.

### 2.5 — Bars / curtain wipe
**Design:** Hard or soft edge sweeping across `u` or `v`, axis and direction configurable.
**Success criteria:** Edge softness param produces a visibly graduated transition at 0 (hard cut) vs. higher values (blurred band); axis toggle (`u` vs `v`) changes sweep direction as expected; effect reaches full coverage and fully clears within its configured duration (no stall partway).

### 2.6 — Meteors
**Design:** Built on the Milestone 1.2 particle primitive — streaks with a fading trail rather than a flat noise field.
**Success criteria:** Individual streaks are visually distinguishable with a clear head and fading tail; streak count/spawn rate and trail length params behave independently (changing one doesn't visibly break the other); passes the particle primitive's determinism/scrub-stability criteria from 1.2.

**Milestone 2 exit criteria:** All six effects are selectable in the clip editor, have working param panels, animate correctly in live preview, and produce correct output through a full bake → fseq round-trip (spot-check a baked sequence's frame data matches what the live preview showed at the same frame).

---

## Milestone 3 — Audio-reactive effects

Depends on Milestone 1.3 (audio envelope pipeline).

### 3.1 — VU / spectrum bars
**Design:** Model (or a configured sub-range) lit proportional to per-band energy from the envelope — a visual bar-graph mapping.
**Success criteria:** Bar height/coverage visibly tracks loud vs. quiet sections of the associated audio track when scrubbing or playing back; behaves sanely (flat/neutral, not erratic) when no `audio_track` is set on the project.

### 3.2 — Beat-triggered strobe/explosion
**Design:** Consumes the beat-flag array from 1.3 to trigger a one-shot flash or to re-fire an existing effect (e.g. `explosion`) at each detected beat.
**Success criteria:** Triggers are audibly/visually aligned with obvious beats in a test track (checked by ear+eye, not just by inspecting the flag array); does not double-fire on a single beat or miss obviously strong beats in the same test track; remains stable (no runaway re-triggering) during sustained loud passages.

### 3.3 — Spectrum-driven color wash
**Design:** Palette position or hue driven by band balance (e.g. bass-heavy → warm end of palette, treble-heavy → cool end).
**Success criteria:** Color visibly shifts between distinct sections of a test track with different tonal balance (e.g. a bass-heavy verse vs. a bright chorus); combines correctly with the Milestone 1.1 palette editor (user's chosen stops are respected, not overridden).

**Milestone 3 exit criteria:** All three effects work correctly against a real project with an attached `audio_track`, degrade gracefully with no `audio_track`, and a bake of an audio-reactive sequence stays in sync with the audio when played back via the existing player.

---

## Milestone 4 — Particle-based effects

Depends on Milestone 1.2 (particle primitive).

### 4.1 — Fireworks
**Design:** Each particle is a closed-form function of launch time, initial velocity, gravity, and a seeded RNG for spread/color variation — built directly on the 1.2 primitive with a parabolic (gravity-affected) path instead of Meteors' straight line.
**Success criteria:** Launch timing/frequency and particle-count-per-burst params behave independently; particles visibly arc and fall under a configurable "gravity" param rather than traveling in a straight line; passes the same determinism/scrub-stability criteria as 1.2.

### 4.2 — Lightning
**Design:** Branching bolts; branch structure regenerated from a per-strike seed rather than cached, since it's cheap to regenerate deterministically on the fly.
**Success criteria:** Bolts visibly branch (not just single straight streaks); re-evaluating the same strike (same seed/time window) produces an identical bolt shape every time, confirming determinism; strike frequency param controls how often new strikes spawn without affecting existing strikes' shapes.

**Milestone 4 exit criteria:** Both effects are selectable and configurable in the clip editor, animate correctly in live preview, and bake correctly, with no reliance on frame-to-frame state (verified the same way as Milestone 2's exit criteria).

---

## Milestone 5 — Volumetric 3D pathway (deferred/stretch)

Not started until Milestones 1–4 are complete and shipped. Recorded here so the shape of the work is planned in advance, not so it's scheduled immediately.

### 5.1 — 3D clip-effect type + evaluation path
**Design:** A parallel `effect3d` member in the clip-effect discriminated union, and an `evaluate3DClip` sibling to `evaluate2DClip` that samples real `(x, y, z, t)` from `DisplayNode` directly, skipping `projectNodes` entirely (no camera/scene selection needed for these effects, since they don't depend on a viewing angle).
**Success criteria:** A minimal placeholder 3D effect (e.g. a solid color gated by a fixed z-range) can be selected in the editor, evaluates correctly across a model's real node positions, and composites correctly alongside existing 1D/2D layers on the same track.

### 5.2 — Gravity-correct rain/snow
**Design:** Falls along the true world gravity axis (project-configurable, likely Z) rather than screen-space `v`, so it looks correct regardless of which camera/scene is active or even with no scene selected.
**Success criteria:** Visually falls "down" consistently across every saved camera scene for the same model, unlike the current `rain`, which is screen-space and therefore changes apparent fall direction when the camera changes.

### 5.3 — True 3D shockwave/explosion
**Design:** Ring/sphere radius computed from real 3D distance from an origin point, rather than 2D `u,v` distance.
**Success criteria:** The shockwave's shape is identical (correct sphere, not a view-dependent ellipse) regardless of which camera scene is selected for viewing it.

### 5.4 — 3D orbit/rotation
**Design:** Color bands or particles rotating around an arbitrary 3D axis — suited to poles, trees, spiral models.
**Success criteria:** Rotation reads correctly as "going around" the model from multiple different camera scenes, not just one.

### 5.5 — Volumetric noise (fire/fog/clouds)
**Design:** 3D simplex noise sampled directly at `(x,y,z,t)` instead of through a 2D projection, giving genuine depth-based variation instead of a 2D pattern that merely looks 3D from one angle.
**Success criteria:** Two nodes at the same projected `(u,v)` but different real depth (`z`) show visibly different noise values — proof the effect is genuinely using depth, not just replicating the 2D version.

**Milestone 5 exit criteria:** At least one effect from each of 5.2–5.5 is shipped, the 3D pathway is documented for adding further 3D effects, and existing 2D effects/param UI are entirely unaffected (no regression in Milestones 2–4's effects).

---

## Explicitly out of scope

- **Conway's Life** — sole iterative-effect idea considered; dropped rather than special-cased.
- **Text/image/video-mapped effects** — needs a font/media asset pipeline; a separate project.
- **Layer transitions built on the Bars/curtain-wipe math** — noted as a natural future reuse of 2.5's wipe math, not part of this plan.

## Open risks / follow-ups to watch during implementation

- **FFT band/beat-detection accuracy** (1.3) was deliberately scoped to "simple energy flux," not a robust beat tracker — if early testing shows it's unreliable enough to undermine 3.2's success criteria, that's a signal to revisit, not silently ship a strobe effect that doesn't track the music.
- **Particle primitive trail math** (1.2) needs a concrete decision on how "distance to path" is computed for curved paths (Fireworks' parabolic arcs) vs. straight ones (Meteors) — flagged in the original discussion as needing care, not fully resolved by this plan; treat as a design task at the start of 1.2, not an afterthought once Meteors is already built.
- **Palette editor UI** (1.1) is the first new shared UI component this plan introduces — worth a quick design review before wiring it into three different effects, since retrofitting three consumers after the fact is more expensive than getting the shape right once.
