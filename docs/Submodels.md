# Submodels — Implementation Plan

## Background

Submodels are the logical opposite of a `ModelGroup`: instead of combining several
models into one target, a submodel carves a single model into named, independently
targetable node subsets (e.g. a "Reindeer" model split into `Nose`, `Legs`, `Torso`,
`Antlers`). Both the whole model and any of its submodels must remain simultaneously
targetable, with results blending exactly the way layers already blend today.

This plan was reached through a design discussion (see conversation history) that
settled the following decisions, which every milestone below assumes as given:

- Submodel node membership is defined via an **interactive 3D picker** (click-toggle +
  drag-box select) against the existing `VirtualDisplay` point cloud — not numeric
  ranges, not XML import (xLights' native `<subModel>` format isn't ingested anywhere
  in this codebase today, and isn't in scope here).
- Submodels are **free-form**: they may overlap each other and need not cover every
  node in their parent model.
- A `ModelGroup` member can be **either a whole model or a specific submodel** of one.
- A track's whole-model target and a submodel target of the same model can be **active
  at the same time**, blending via the same `blend_mode`/`opacity` machinery layers
  already use.
- **`Track` is removed entirely.** `SequenceProject` holds one flat, ordered
  `Layer[]`; each `Layer` carries its own target. The Timeline shows every layer as a
  single flat list in project order (no grouping), reorderable in place.
- `Layer.target` is a **discriminated union** (`{ type: "model" | "group" | "submodel";
  ... }`) so fields like `submodel`/`projection_mode` only exist on the variants where
  they're meaningful, rather than being always-present-but-sometimes-ignored optional
  fields.
- **No migrations, anywhere, for this feature.** Not for the `Track` → flat `Layer[]`
  change, not for `ModelGroup`'s membership shape change. Existing project and
  model-group files are expected to be cleared and recreated; the existing
  `migrateProject` legacy-shape shim (`web/src/lib/sequenceProject.ts:179-195`) is
  removed as part of this work, not kept alongside the new shape.

**Explicit callout**: changing `ModelGroup`'s membership shape (Milestone 3) means any
existing `model_groups.json` (a flat `string[]` per group today) will no longer parse
as intended. Per the no-migrations decision, this file needs to be cleared/recreated
too, the same way the sequence project file was — this wasn't mentioned explicitly
before now, so flagging it here before that milestone starts.

## Guiding principles

1. **No migrations.** Every data-shape change in this plan ships without a
   backward-compatibility shim. Old files don't load; they get recreated.
2. **Reuse the existing generalized node-list plumbing.** `evaluate2DClip`/
   `evaluate3DClip` already accept an arbitrary `DisplayNode[]` plus an index-mapping
   function rather than assuming a contiguous range — submodels' non-contiguous node
   sets slot into that unchanged. Only the 1D path and the top-level composite loop
   need real rework.
3. **One flat order, one blend loop.** Every layer — whatever it targets — is one item
   in one ordered list; the compositor makes one pass over that list, painting each
   layer's evaluated colors onto a single whole-show canvas, in order. No per-track or
   per-model special-casing.

Do not start a milestone until the previous one's success criteria are met.

---

## Milestone 0 — Baseline check

**Goal:** Confirm the repo builds clean before touching anything.

**Success criteria:**
- `cargo build` succeeds with no new warnings.
- `cd web && pnpm run check` and `pnpm exec eslint .` report the same baseline as
  today (the two pre-existing, unrelated issues noted in prior sessions — nothing new).

---

## Milestone 1 — Submodel backend + data model

**Goal:** Submodels can be created, listed, and deleted via the API, with no UI yet.

### Tasks
1. Add a Rust `Submodel` struct (`src/models.rs`): `{ model: String, name: String,
   nodes: Vec<u32> }`, with `#[utoipa::path]`/OpenAPI schema annotations matching the
   style of existing doc-only/CRUD types (e.g. `ModelGroup` in the same file).
2. Add a new storage type/endpoints (`src/web/submodels.rs`, mirroring
   `src/web/model_groups.rs`'s list/get/put/delete shape exactly): submodels persist as
   a flat `Vec<Submodel>` in one file (e.g. `submodels.json`), the same
   generic-file-storage pattern `model_groups.rs` already uses. Register the module and
   routes (`src/web/mod.rs`, `src/web/router.rs`) alongside the existing
   `model_groups` routes.
3. Regenerate the TS client (`web/src/lib/client/*`) so `Submodel` and its CRUD
   functions are available the same way `ModelGroup`'s are.
4. Add a small `web/src/lib/submodels.ts` helper: a `nodesForSubmodel(submodel,
   displayNodes)` function filtering `DisplayNode[]` by membership in
   `submodel.nodes` (a `Set` for O(1) lookup) — the submodel equivalent of
   `nodesForModel` in `sequenceCompositor.ts`.

### Success criteria
- `cargo build` succeeds.
- With the server running: `curl -X PUT .../api/submodel/... ` (or whatever the final
  route shape is) creates a submodel with a `nodes` array; a follow-up list call
  returns it; a follow-up delete removes it — mirroring the exact curl-based
  verification style already used for `ModelGroup`/`Project` endpoints.
- `pnpm run check` passes with the regenerated client types.
- A unit/script check confirms `nodesForSubmodel` returns exactly the `DisplayNode`s
  whose `.node` is in the submodel's `nodes` list, in the order given by
  `displayNodes`, for a hand-constructed non-contiguous node set (e.g. `[3, 1, 40]`)
  proving no accidental range/contiguity assumption leaked in.

---

## Milestone 2 — Submodels management UI (3D picker)

**Goal:** A user can visually select nodes on a real model and save that selection as
a named submodel.

**Depends on:** Milestone 1.

### Tasks
1. New route (e.g. `web/src/routes/submodels/+page.svelte`): pick a model from a list,
   then show a 3D view scoped to that model's own nodes (reusing `VirtualDisplay`'s
   point-cloud rendering, filtered to `nodesForModel(model, displayNodes)` rather than
   every node in the show).
2. Click-toggle selection: clicking a node (nearest-point hit test within a small
   screen-space radius) adds/removes it from the submodel currently being edited.
3. Drag-box (marquee) select: dragging a rectangle in screen space projects every
   model node to screen coordinates each frame and toggles/selects everything inside
   the rectangle.
4. Three distinct visual states per node: unselected, selected for the submodel
   currently being edited, and "already belongs to a different existing submodel of
   this model" (since overlap is allowed and should be visible while editing).
5. A list of the current model's existing submodels (create new / rename / delete /
   re-open for editing), persisting via Milestone 1's CRUD.

### Success criteria
- Selecting a mix of nodes via click and via drag-box, saving as a new submodel, then
  reloading the page shows that submodel with the exact same node set persisted.
- Creating a second, deliberately overlapping submodel on the same model and reopening
  the first one shows the overlapping nodes flagged as "belongs to another submodel"
  while editing the second.
- Deleting a submodel removes it from the list and from subsequent API list calls.
- `pnpm run check`/`eslint` pass with no new errors.

---

## Milestone 3 — `ModelGroup` mixed membership

**Goal:** A group can contain whole models and/or specific submodels as members.

**Depends on:** Milestone 1.

### Tasks
1. Change the Rust `ModelGroup` struct's membership field from `models: Vec<String>`
   to `members: Vec<GroupMember>`, where `GroupMember` is a serde-tagged enum:
   `{ kind: "model", name: String } | { kind: "submodel", model: String, submodel:
   String }` — same `kind`-tag discriminated-union convention already used elsewhere
   in this codebase (e.g. `ClipEffect`'s `kind: "effect2d"`/`"effect3d"`).
2. Update the TS type (regenerated) and `ModelGroupEditor.svelte` so a member can be
   added as either "a whole model" or "a submodel of a model" (model picker, then an
   optional submodel picker sourced from Milestone 1/2's data).
3. No change yet to how the compositor *resolves* group membership — that's
   Milestone 5. This milestone is data model + editor UI only.

### Success criteria
- `cargo build` succeeds.
- Creating a group with at least one whole-model member and at least one submodel
  member, saving, and reloading the group editor shows both member kinds correctly
  and distinctly.
- `pnpm run check`/`eslint` pass.
- **Explicit reminder**: before this milestone starts, `.instance/storage/other/
  model_groups.json` (or wherever it lives) needs to be cleared/recreated, per the
  no-migrations decision — the old `models: string[]` shape won't parse as the new
  type.

---

## Milestone 4 — Flatten `SequenceProject` to a project-wide ordered `Layer[]`

**Goal:** The data model itself supports one flat, reorderable list of layers, each
with its own target — with `Track` and `migrateProject` removed.

### Tasks
1. In `web/src/lib/sequenceProject.ts`: remove `Track` entirely. Add:
   ```ts
   type LayerTarget =
     | { type: "model"; name: string }
     | { type: "group"; name: string; projection_mode?: "per_model" | "group" }
     | { type: "submodel"; model: string; submodel: string };

   interface Layer {
     id: string;
     target: LayerTarget;
     blend_mode: BlendMode;
     opacity: number;
     clips: Clip[];
   }
   ```
   `SequenceProject.tracks: Track[]` becomes `SequenceProject.layers: Layer[]`.
2. Delete `migrateProject` and every call site that wraps a loaded project in it
   (`+page.svelte`, `popout/+page.svelte`) — loaded JSON is assigned directly.
3. Update every other reference to the old `Track`/nested-`Layer` shape (`ClipModal`,
   `TrackPanel`, `bake.ts`, `sequenceCompositor.ts`'s type imports) to compile against
   the new flat shape. Compositor *logic* changes are Milestone 5 — this task is about
   getting every file to typecheck against the new shape, even if `composite()`'s
   internals are still being reworked in parallel.

### Success criteria
- `pnpm run check` passes with zero references to `Track` anywhere in `web/src`
  (`grep -rn "Track" web/src` returns nothing from this feature's code — pre-existing,
  unrelated hits like `TrackPanel`'s filename during the transition don't count once
  Milestone 6 renames/removes it).
- `migrateProject` no longer exists in the codebase; nothing imports it.
- A freshly created project (empty `layers: []`) saves and loads via the existing
  project CRUD endpoints without error.

---

## Milestone 5 — Compositor rewrite: single flat pass, whole-show canvas

**Goal:** `composite()` paints every layer, in order, onto one shared canvas spanning
every node in the show — replacing the old per-track/per-model bucketing.

**Depends on:** Milestones 1, 3, 4.

### Tasks
1. Rewrite `composite()` in `sequenceCompositor.ts`: build one `Color[]` canvas sized
   to the whole show's total node count (gray-filled, same as today's per-model
   default). Iterate `project.layers` in array order; for each layer, resolve
   `layer.target` to a `DisplayNode[]` subset:
   - `"model"` → `nodesForModel(model, displayNodes)` (unchanged).
   - `"group"` → for each `GroupMember`: whole-model members contribute
     `nodesForModel`; submodel members contribute `nodesForSubmodel` restricted to
     that specific model. Concatenate per the group's existing cascade semantics
     (`projection_mode`) where applicable.
   - `"submodel"` → `nodesForSubmodel(submodel, displayNodes)` (Milestone 1).
2. Evaluate the layer's active clip (1D/2D/3D, whichever `isEffect2D`/`isEffect3D`
   determines) over that node subset, same evaluate1DClip/evaluate2DClip/
   evaluate3DClip functions as today, but generalized to accept a `count`/node list
   derived from the resolved subset rather than always `model.ChannelCount/3`.
3. For 1D effects specifically: since a submodel or a group-of-submodels target can be
   non-contiguous, the flat 1D output array needs the same index-remapping
   (`toOutputIndex`-style) that 2D/3D already use — 1D can no longer assume its output
   slots directly line up with contiguous model channel order once a submodel/group
   target is in play.
4. Blend each layer's contribution onto the shared canvas at just the node positions
   it touches, using that layer's own `blend_mode`/`opacity` — the same
   `blendColor`/`applyOpacity` functions already used today, just invoked once per
   layer against the shared canvas instead of once per track against a per-model
   buffer.
5. Delete `compositeModel`, `evaluateLayer`'s old per-track signature, and
   `GroupCascade`'s old `tracksByModel`/`cascadeByModel` bucketing — replaced by the
   single flat pass.

### Success criteria (concrete, must all pass)
- **Whole-model only**: one layer targeting a whole model with a Solid Red clip →
  every node of that model is red; no other model's nodes are affected.
- **Whole-model + submodel, submodel on top**: layer A (earlier in `layers`) targets
  the whole model with Solid Red; layer B (later) targets a submodel of the same
  model with Solid White, `blend_mode: "normal"`, `opacity: 100` → composite shows red
  everywhere on that model except layer B's submodel nodes, which are white.
- **Reordering flips which one wins**: moving layer B before layer A in the array
  flips the result — the (now-later) whole-model layer covers the submodel's nodes
  too, since it's on top. This is the core proof that order is doing what it's
  supposed to.
- **Group with mixed membership**: a layer targeting a group containing one whole
  model and one submodel-of-a-different-model member only affects, respectively, the
  whole model's nodes and that specific submodel's node subset — not the entire
  second model.
- **Bake/preview parity**: baking a project with the above layer arrangement
  (`bake.ts`) produces frame data identical to what the live preview shows at the same
  frame — the same regression property the existing effects work already relies on.
- `pnpm run check`/`eslint` pass; `cargo build` succeeds (no Rust changes expected in
  this milestone, but confirming no accidental breakage).

---

## Milestone 6 — Timeline UI: flat layer list, inline target, reordering

**Goal:** The sequence editor UI matches the flattened data model — no more track
concept anywhere in the UI.

**Depends on:** Milestones 4, 5.

### Tasks
1. Replace `TrackPanel`'s track-then-layers structure with one flat, ordered list of
   layer rows spanning the whole project (no grouping — confirmed as the simplest
   option). Each row shows its own target inline (a compact model/group/submodel
   picker) rather than requiring a separate track-selection step first.
2. "Add layer" becomes a standalone action: creating a new layer immediately prompts
   for its target (model, group, or model+submodel) as part of creation, since there's
   no pre-existing track to attach it to.
3. Reorder controls directly on each layer row (up/down arrows, consistent with the
   existing per-layer reorder buttons' interaction style, or drag — implementation's
   choice) that mutate `project.layers`' array order directly.
4. Update `ClipModal`/`ClipForm` call sites for the new `Layer`/target shape — `Clip`
   itself is unchanged, so this should be plumbing, not redesign.
5. Remove any now-dead track-specific code/components once the flat list fully
   replaces them.

### Success criteria
- From an empty project, a user can: add a layer, pick a whole-model target, add a
  clip, and see it render in the live preview.
- Add a second layer targeting a submodel of the same model, add a clip, see it
  render alongside the first (per Milestone 5's blend semantics).
- Reordering the two layers via the UI visibly changes the live preview output,
  matching Milestone 5's "reordering flips which one wins" behavior.
- No track-selection UI, route, or concept remains anywhere in the app — confirmed by
  a manual click-through of the sequence editor.
- `pnpm run check`/`eslint` pass.

---

## Milestone 7 — End-to-end verification and cleanup

**Goal:** The whole feature works together on a real project, and nothing dead is
left behind.

**Depends on:** Milestones 1-6.

### Tasks
1. Manual QA pass using a real model with 2+ submodels defined via Milestone 2's
   picker: build a project with a group containing a mix of whole-model and submodel
   members, multiple layers targeting overlapping node sets across model/group/
   submodel targets, exercise reordering, blend modes, live preview, and baking.
2. Grep the codebase for leftover references to removed concepts (`Track`,
   `migrateProject`, `compositeModel`, `cascadeByModel`, `tracksByModel`) and delete
   anything still dangling.
3. Final full-repo checks.

### Success criteria
- The manual QA scenario in task 1 behaves correctly end-to-end (live preview and a
  baked `.fseq` agree, blend order behaves as designed, submodel/group node
  resolution is correct) — this is the final, holistic proof the feature works as a
  whole, not just per-milestone in isolation.
- `grep -rn "Track\b\|migrateProject\|compositeModel\|cascadeByModel\|tracksByModel"
  web/src` returns nothing.
- `cargo build`, `pnpm run check`, and `pnpm exec eslint .` all pass with no new
  issues beyond the pre-existing baseline noted in Milestone 0.

---

## Explicitly out of scope

- Importing xLights' native `<subModel>` XML definitions — this app doesn't parse
  xLights' layout XML at all today; adding that is a separate, larger effort.
- Any migration path for existing project or model-group files — per the
  no-migrations decision, both are expected to be cleared and recreated.
- Deciding the exact submodel CRUD endpoint shapes (single-item vs whole-set-per-model
  PUT) beyond "mirrors `model_groups.rs`'s pattern" — left to Milestone 1's
  implementation.
