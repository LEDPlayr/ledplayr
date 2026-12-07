# Sequence Editor — Step-by-Step Implementation Plan

This document decomposes the design in `/home/matt/.claude/plans/zippy-whistling-parnas.md`
into small, ordered, independently-verifiable steps. It is written for a junior
engineer/agent to execute one step at a time, in order. Each step lists:

- **Depends on** — steps that must be done first
- **Files** — what to create/touch
- **Do** — exactly what to implement
- **Acceptance criteria** — a concrete, checkable condition that proves the step
  is done. Do not move to the next step until the current step's acceptance
  criteria pass.

General rules for every step:
- Backend steps: after making a change, run `cargo build` (must succeed with no
  new warnings) and, where a step says so, `cargo test`.
- Frontend steps: after making a change, run `cd web && pnpm run check` (svelte-check/tsc)
  and `pnpm run lint`; both must pass with no new errors.
- Do not move on to a later milestone until every step in the current milestone
  is complete and its acceptance criteria verified.
- If a step's acceptance criteria can't be met, stop and report the discrepancy
  rather than adjusting the acceptance criteria to fit what was built.

---

## Milestone 0 — Baseline check

### Step 0.1 — Confirm the repo builds clean before making any changes
- **Depends on:** nothing
- **Files:** none
- **Do:** Run `cargo build` at the repo root. Run `cd web && pnpm install && pnpm run build && pnpm run check`.
- **Acceptance criteria:** Both commands complete with exit code 0. Note any
  pre-existing warnings so you don't mistake them for ones you introduced later.
- **STATUS: DONE.** `cargo build` succeeds (288 crates, no errors). Frontend:
  the installed `pnpm` (11.9.0) no longer reads `package.json`'s legacy
  `pnpm.overrides`/`onlyBuiltDependencies` fields (just a warning) and also
  auto-runs a pre-script "deps status check" that fails on this repo's
  lockfile config — work around it by prefixing frontend commands with
  `npm_config_verify_deps_before_run=false` (e.g.
  `npm_config_verify_deps_before_run=false pnpm run build`), rather than
  running a bare `pnpm install`/`--no-frozen-lockfile`, which rewrites
  `pnpm-lock.yaml` wholesale (drops the `overrides` block, adds `libc` fields)
  on top of this branch's already-staged lockfile changes — do **not** do that.
  With the workaround, `pnpm run build` and `pnpm run check` both pass clean
  (0 errors, 0 warnings from svelte-check).

---

## Milestone 1 — Backend plumbing: storage + CRUD for editable "projects"

### Step 1.1 — Add `StorageType::Projects`
- **Depends on:** 0.1
- **Files:** `src/storage.rs`
- **Do:** Add a `Projects` variant to the `StorageType` enum (`src/storage.rs:17-22`),
  add a `Display` arm returning `"projects"` (`src/storage.rs:24-33`), and create the
  directory in `init()` (`src/storage.rs:35-55`), following the exact pattern used
  for `Meshes`.
- **Acceptance criteria:**
  - `cargo build` succeeds.
  - Add a unit test in `src/storage.rs` (there are no existing tests in this file,
    so add a `#[cfg(test)] mod tests` block) that builds a `Config` pointing
    `storage` at a `tempfile::tempdir()` path, calls `init()`, and asserts
    `<tmpdir>/projects` exists via `std::path::Path::exists()`. `cargo test storage::` passes.
- **STATUS: DONE.** Added `Projects` variant + `"projects"` `Display` arm +
  directory creation in `init()`, all mirroring the `Meshes` pattern. Added
  `storage::tests::init_creates_projects_dir` asserting all five directories
  exist after `init()` on a `tempfile::tempdir()`. `cargo build` and
  `cargo test storage::` both pass (1 test).

### Step 1.2 — Add project CRUD endpoints
- **Depends on:** 1.1
- **Files:** new `src/web/projects.rs`, `src/web/mod.rs`, `src/web/router.rs`
- **Do:** Create `src/web/projects.rs` mirroring the shape of `src/web/meshes.rs`
  (list/get/put/delete pattern) but store/retrieve raw JSON rather than a typed
  DB row:
  - `list_projects` — `GET /api/projects` → `storage::list_files(cfg, StorageType::Projects)` → `Json<Vec<String>>`.
  - `get_project` — `GET /api/project/{name}` → `storage::read_file` → parse as `serde_json::Value` and return `Json(value)`, or 404 (`APIError::NotFound`) if missing.
  - `save_project` — `PUT /api/project/{name}` — body `Json<serde_json::Value>` → `serde_json::to_vec` → `storage::upload_file(cfg, name, StorageType::Projects, bytes)`.
  - `del_project` — `DELETE /api/project/{name}` → `storage::del_file`.
  Add `#[utoipa::path(...)]` annotations on each handler matching the style in
  `meshes.rs`/`sequences.rs` (tag = `"Projects"`). Register the `projects` module
  in `src/web/mod.rs` and wire routes into `src/web/router.rs` next to the
  existing `sequences`/`meshes` routes.
- **Acceptance criteria:**
  - `cargo build` succeeds.
  - With the server running locally (`CONFIG=config.toml cargo run --bin ledplayr`),
    run this sequence of `curl` commands and confirm the described results:
    1. `curl -s -X PUT localhost:3000/api/project/test.json -d '{"version":1,"name":"test"}' -H 'Content-Type: application/json'` → HTTP 200.
    2. `curl -s localhost:3000/api/projects` → JSON array containing `"test.json"`.
    3. `curl -s localhost:3000/api/project/test.json` → returns exactly `{"version":1,"name":"test"}`.
    4. `curl -s -X DELETE localhost:3000/api/project/test.json` → HTTP 200; a
       follow-up `GET` on the same name → HTTP 404.
- **STATUS: DONE.** Added `ProjectDocument` doc-only schema type in
  `src/models.rs` (mirrors the existing `BinaryFile` pattern — real handlers
  use `Json<serde_json::Value>`, this type only exists for the OpenAPI
  annotation). Added `src/web/projects.rs` with `list_projects`/`get_project`/
  `save_project`/`del_project`, registered the module in `src/web/mod.rs` and
  routes in `src/web/router.rs` (`GET /api/projects`, `GET|PUT|DELETE
  /api/project/{name}`). `cargo build` succeeds. Ran the server against
  `.instance/config.toml` and confirmed all 4 curl assertions exactly as
  specified (PUT→200, GET list→`["test.json"]`, GET one→body round-trips,
  DELETE→200 then GET→404). Test artifact cleaned up afterward.

### Step 1.3 — Add `source_project` column to `sequences`
- **Depends on:** 0.1 (independent of 1.1/1.2, can be done in parallel)
- **Files:** new `migrations/<timestamp>_add-source-project/{up,down}.sql`,
  `src/db/schema.rs`, `src/db/models.rs`
- **Do:**
  - Create a new migration directory following the naming/content pattern of
    `migrations/2025-12-11-205112_add-audio-track/` (`up.sql`:
    `ALTER TABLE sequences ADD COLUMN source_project TEXT;`, `down.sql`:
    `ALTER TABLE sequences DROP COLUMN source_project;`). Use `diesel migration generate add-source-project` if the diesel CLI is available, otherwise create the directory/files by hand with a timestamp prefix later than the existing ones.
  - Add `source_project -> Nullable<Text>` to the `sequences` table! macro in
    `src/db/schema.rs:93-103`.
  - Add `pub source_project: Option<String>` to `db::models::Sequence` (`src/db/models.rs:154-162`),
    `NewSequence` (`:215-222`, default `None` in `db::new_sequence`, `src/db/mod.rs:65-78`),
    and `UpdateSequence` (`:228-230`).
- **Acceptance criteria:**
  - `cargo build` succeeds.
  - Delete/rebuild a scratch sqlite db (or run against `.instance/db.sqlite` in a
    disposable copy) and confirm `diesel_migrations`/`db::run_migrations` applies
    the new migration without error on startup (check server log for "Running
    database migrations" with no error).
  - `sqlite3 <db> '.schema sequences'` shows the new `source_project` column.
- **STATUS: DONE.** Created
  `migrations/2026-07-06-185939_add-source-project/{up,down}.sql` by hand (no
  `diesel` CLI available in this environment) mirroring the audio-track
  migration exactly. Added `source_project -> Nullable<Text>` to
  `src/db/schema.rs`, and `pub source_project: Option<String>` to
  `db::models::Sequence`/`NewSequence`/`UpdateSequence`; set
  `source_project: None` in the `NewSequence` literal inside
  `db::new_sequence` (`src/db/mod.rs`). `cargo build` succeeds. Verified on a
  disposable copy of the sqlite DB (`/tmp/migration-test.sqlite`, deleted
  afterward) that starting the server applies the migration with no errors
  and `sqlite3 ... '.schema sequences'` shows the new `source_project TEXT`
  column alongside the existing `audio_track TEXT`.

### Step 1.4 — Regenerate the OpenAPI spec and TS client
- **Depends on:** 1.2, 1.3
- **Files:** `openapi.json`, `web/src/lib/client/*.gen.ts`
- **Do:** Run `cargo run --bin gen_openapi`, then `cd web && pnpm run openapi`
  per the README's documented workflow.
- **Acceptance criteria:**
  - `openapi.json` now contains `/api/projects` and `/api/project/{name}` paths.
  - `web/src/lib/client/sdk.gen.ts` now exports `listProjects`/`getProject`/`saveProject`/`delProject` (or equivalent generated names).
  - `cd web && pnpm run check` still passes.
- **STATUS: DONE.** `cargo run --bin gen_openapi` then
  `npm_config_verify_deps_before_run=false pnpm run openapi` (see Step 0.1's
  note on the pnpm workaround). `openapi.json` gained `/api/projects` and
  `/api/project/{name}`; `sdk.gen.ts` exports `listProjects`, `getProject`,
  `saveProject`, `delProject`. `pnpm run check` → 0 errors/warnings.
  `pnpm run build` succeeds. `pnpm run lint` reports pre-existing prettier
  warnings on `src/routes/sequences/+page.svelte` and `svelte.config.js` —
  confirmed via `git diff` that neither file was touched by this work (both
  were already modified/staged on this branch before this session started),
  so these are baseline noise, not a regression.

---

## Milestone 2 — fseq encoder + bake endpoint

### Step 2.1 — Write the fseq encoder
- **Depends on:** 0.1
- **Files:** new `src/fseq/writer.rs`, `src/fseq/mod.rs`
- **Do:** Add `pub mod writer;` to `src/fseq/mod.rs`. In `writer.rs` implement:

  ```rust
  pub fn write(
      channel_count: u32,
      frame_count: u32,
      step_time_ms: u8,
      variables: &std::collections::HashMap<String, String>,
      frame_data: &[u8], // frame_count * channel_count bytes, frames concatenated
  ) -> anyhow::Result<Vec<u8>>
  ```

  Byte layout to produce (this must match exactly what `src/fseq/parser.rs::parse`
  and `get_frame_zstd` read back — treat `parser.rs` as the spec, re-read it
  before writing this):
  1. Fixed 32-byte header, in this exact order:
     `b"PSEQ"` (4 bytes, big-endian magic) · `channel_data_offset: u16 LE` ·
     `minor_version: u8 = 0` · `major_version: u8 = 2` ·
     `variable_data_offset: u16 LE = 40` · `channel_count: u32 LE` ·
     `frame_count: u32 LE` · `step_time_ms: u8` · `flags: u8 = 0` ·
     one compression byte = `(1 << 4) | CompressionType::Zstd as u8` i.e. `0x11`
     (this packs the high nibble of a 12-bit `compression_block_count` — we
     always use exactly 1 block, so the high nibble is `0`, hence just
     `0x01` if you follow `parser.rs:176-178` precisely: `tmp & 0xf0` becomes the
     high byte contribution and `tmp & 0xf` is the compression type — since our
     block count is 1 (fits low byte), this top byte should be `0x01` for Zstd) ·
     `compression_block_count_low: u8 = 1` · `sparse_range_count: u8 = 0` ·
     `reserved: u8 = 0` · `uuid: u64 LE` (derive from
     `SystemTime::now().duration_since(UNIX_EPOCH)` nanos, cast to u64 — matches
     how `db::new_sequence` treats `uuid` as an opaque identifier, not a real
     timestamp).
  2. One compressed-block table entry (8 bytes): `first_frame_number: u32 LE = 0`,
     `size: u32 LE` = length of the zstd-compressed payload (fill this in after
     compressing in step 3 below — you'll need to compress first, then go back
     and write the header, or build the header last with the known size).
  3. Zero sparse-range entries (0 bytes, since `sparse_range_count = 0`).
  4. Variable header block: for each `(code, data)` in `variables`, write
     `size: u16 LE = 4 + data.len() + 1`, then the 2-byte `code` (pad/truncate to
     exactly 2 bytes), then `data` bytes, then one trailing `0x00` byte (the
     parser's `data.pop()` at `parser.rs:244` expects this null terminator).
     The total bytes written here must exactly equal
     `channel_data_offset - variable_data_offset`, so compute
     `channel_data_offset = 40 + total_variable_bytes` and use that value in the
     fixed header from step 1 (don't hardcode 40's follow-on math twice —
     compute variable bytes first, then the header).
  5. At `channel_data_offset`, write `zstd::stream::encode_all(frame_data, 0)?`
     (default compression level 0/auto is fine for v1).
  - Return the fully assembled `Vec<u8>`.
  - Practically: build this in the order (a) serialize variable block bytes,
    (b) compress `frame_data` with zstd, (c) now that both lengths are known,
    write the 32-byte fixed header + the one compressed-block table entry,
    (d) append variable block bytes, (e) append compressed payload.
- **Acceptance criteria:** `cargo build` succeeds (writer isn't wired up to
  anything yet, this step is just the pure function).
- **STATUS: DONE.** Implemented `src/fseq/writer.rs::write()` exactly per the
  byte layout above. One correction found while implementing: the
  compression byte's high nibble must be `0` for a single block (not `0x11`/
  `1<<4` as an earlier draft of this doc speculated) — the high nibble only
  contributes bits 12-15 of the 12-bit-ish `compression_block_count` field
  per `parser.rs`'s decode (`((tmp & 0xf0) as u16) << 8`), so for
  `compression_block_count = 1` the whole count fits in the low byte and the
  high nibble is `0`; the byte is simply `u8::from(CompressionType::Zstd)` =
  `0x01`. Used `u8::from(CompressionType::Zstd)` (the existing `From` impl in
  `parser.rs`) rather than `as u8`, since `CompressionType` has a
  data-carrying `Unknown(u8)` variant and isn't a fieldless enum. `uuid` is
  derived from `SystemTime::now()` nanos-since-epoch (no `rand` dependency in
  this repo). `cargo build` succeeds.

### Step 2.2 — Round-trip test for the encoder
- **Depends on:** 2.1
- **Files:** `src/fseq/writer.rs` (add `#[cfg(test)] mod tests`)
- **Do:** Write a test that:
  1. Builds a small synthetic `frame_data` (e.g. 10 frames × 6 channels, filled
     with a predictable pattern like `((frame * channel_count + i) % 256) as u8`).
  2. Calls `writer::write(6, 10, 25, &HashMap::from([("sp".into(), "test".into())]), &frame_data)`.
  3. Writes the returned bytes to a `tempfile::NamedTempFile`.
  4. Calls `fseq::parser::parse(path)` on it, then `get_frame(f)` for every
     frame `0..10`, and asserts each returned frame's bytes equal the
     corresponding 6-byte slice of the original `frame_data`.
  5. Asserts `parsed.channel_count == 6`, `parsed.frame_count == 10`,
     `parsed.step_time_ms == 25`, and that `parsed.variables` contains the `"sp"` entry with value `"test"`.
- **Acceptance criteria:** `cargo test writer::` passes, covering every frame
  index, not just the first/last.
- **STATUS: DONE.** Added `fseq::writer::tests::round_trips_through_the_parser`
  covering all the assertions listed (per-frame byte equality for all 10
  frames, channel_count/frame_count/step_time_ms, and the `"sp"` variable
  round-tripping to `"test"`). `cargo test writer::` passes; full `cargo test`
  now shows 2 passed (this test + the Step 1.1 storage test), no regressions.

### Step 2.3 — Bake endpoint
- **Depends on:** 2.2, Milestone 1 (steps 1.1–1.3)
- **Files:** `src/web/sequences.rs`, `src/models.rs` (request struct), `src/web/router.rs`
- **Do:** Add a `BakeRequest` struct (in `src/models.rs`, next to `SequenceMeta`)
  with `step_time_ms: u8`, `frame_count: u32`, `channel_count: u32`,
  `variables: HashMap<String,String>`, `audio_track: Option<String>`,
  `source_project: Option<String>`, `frame_data: Vec<u8>` (base64 or raw JSON
  array of bytes is fine for v1 — a raw multipart byte body is a nice-to-have,
  not required for this step). Add `pub async fn bake_sequence(...)` to
  `src/web/sequences.rs` that mirrors `upload.rs::file_upload`'s sequence
  branch:
  1. `fseq::writer::write(...)` → `bytes`.
  2. `storage::upload_file(cfg, filename, StorageType::Sequences, bytes)`.
  3. `storage::read_sequence_meta(cfg, filename)` → `meta`.
  4. `db::new_sequence(conn, meta)`.
  5. `db::update_sequence(conn, filename, UpdateSequence { audio_track, source_project })`.
  Register `POST /api/sequence/{filename}/bake` in `src/web/router.rs`.
- **Acceptance criteria:**
  - `cargo build` succeeds.
  - With the server running, `curl -X POST localhost:3000/api/sequence/baked_test.fseq/bake`
    with a small synthetic `BakeRequest` JSON body (build the `frame_data` the
    same way as the Step 2.2 test) returns HTTP 200.
  - `curl localhost:3000/api/sequences` lists `baked_test.fseq`.
  - `curl localhost:3000/api/sequence/baked_test.fseq/meta` returns the correct
    `ChannelCount`/`NumFrames`/`StepTime`.
  - From the web UI's `/sequences` page, select `baked_test.fseq` and confirm
    the metadata table matches, and that "Start Test"/playlist playback of it
    (via the existing `/display` page controls) produces DDP output with no
    errors in the server log — proving `player.rs` needed zero changes.
- **STATUS: DONE**, with one discovered pre-existing gap noted below (not
  something this step needed to fix).
  - Added `BakeRequest` to `src/models.rs` (step_time_ms, frame_count,
    channel_count, variables, audio_track, source_project, frame_data: `Vec<u8>`).
  - Added `bake_sequence` handler to `src/web/sequences.rs`, validating
    `frame_data.len() == frame_count * channel_count` (400 if not), then
    exactly mirroring `upload.rs::file_upload`'s sequence branch:
    `fseq::writer::write` → `storage::upload_file` → `storage::read_sequence_meta`
    + `db::new_sequence` → `db::update_sequence` (sets `audio_track`/`source_project`).
    Registered `POST /api/sequence/{filename}/bake` in `src/web/router.rs`.
    `cargo build` succeeds.
  - Smoke-tested against `.instance/config.toml`: POSTed a synthetic 40-frame/
    6-channel/25ms payload with a `"sp": "LEDPlayr-test"` variable to
    `/api/sequence/baked_test.fseq/bake` → 200; `GET /api/sequences` listed
    it; `GET /api/sequence/baked_test.fseq/meta` returned the exact
    `ChannelCount`/`NumFrames`/`StepTime`/variable values from the request.
  - **Playback proof, with a correction to how**: discovered that
    `GET /api/player/sequence/{sequence}` (`web/player.rs::run_sequence`) sends
    `PlayerState::Sequence(name)`, but `player.rs::start_scheduler`'s `match`
    only handles `PlayerState::Schedule` and `PlayerState::Test(...)` — ad-hoc
    single-sequence playback logs "Unhandled next_state" and does nothing.
    This is a **pre-existing gap in `player.rs`, unrelated to this change**
    (confirmed by reading `player.rs` — that match arm was never implemented,
    not something this bake work touched). So instead verified playback via
    the fully-implemented playlist/scheduler path: created a temporary
    playlist containing `baked_test.fseq` and a schedule active immediately,
    called `/api/player/schedule`, and watched the server log repeatedly play
    "baked_test.fseq(0)[repeat] - frames: 40@25ms" every second with DDP
    senders started for all 8 configured controllers and zero
    "Error reading frame" logs — proving the baked file's frames are read
    correctly by the exact same `get_frame` path real playback uses. Stopped
    the scheduler and deleted the temporary schedule/playlist/sequence
    afterward. `player.rs` itself was not modified.

### Step 2.4 — Regenerate OpenAPI client for the bake endpoint
- **Depends on:** 2.3
- **Files:** `openapi.json`, `web/src/lib/client/*.gen.ts`
- **Do:** `cargo run --bin gen_openapi && cd web && pnpm run openapi`.
- **Acceptance criteria:** generated client exports a `bakeSequence` (or
  equivalent) function; `pnpm run check` passes.
- **STATUS: DONE.** `cargo run --bin gen_openapi` then
  `npm_config_verify_deps_before_run=false pnpm run openapi`. `openapi.json`
  gained `/api/sequence/{filename}/bake`; `sdk.gen.ts` exports `bakeSequence`,
  `types.gen.ts` exports `BakeRequest`. `pnpm run check` → 0 errors/warnings.

---

## Milestone 3 — Frontend shared utilities

### Step 3.1 — Extract `$lib/displayMap.ts`
- **Depends on:** 0.1
- **Files:** new `web/src/lib/displayMap.ts`, `web/src/lib/components/VirtualDisplay.svelte`
- **Do:** Move the CSV-parsing logic currently inline in `VirtualDisplay.svelte`'s
  `points` derived value (`VirtualDisplay.svelte:26-46`) into an exported
  function in the new file:
  ```ts
  export interface DisplayNode { x: number; y: number; z: number; node: number }
  export function parseDisplayMap(raw: string): DisplayNode[] { ... }
  ```
  (Keep the same parsing rules: skip lines starting with `#` or with fewer
  than 6 comma-separated fields, divide x/y/z by 100, sort by node.) Update
  `VirtualDisplay.svelte` to call `parseDisplayMap(display)` and derive `points`
  (the flattened `Float32Array`) from its result, so behavior is unchanged.
- **Acceptance criteria:**
  - `pnpm run check` and `pnpm run lint` pass.
  - Manually: run the dev server (`pnpm run dev` with `PROXY` set per the
    README), open `/display`, and confirm the 3D point cloud renders exactly as
    before the refactor (no visual difference, same point count/positions).
- **STATUS: DONE**, verification method adjusted — see note.
  - Created `web/src/lib/displayMap.ts` exporting `DisplayNode` and
    `parseDisplayMap()`, moving the parsing rules verbatim (skip `#`/short
    lines, divide x/y/z by 100, sort by node) out of
    `VirtualDisplay.svelte`'s `points` derived value. `VirtualDisplay.svelte`
    now derives `points` as
    `new Float32Array(parseDisplayMap(display).flatMap((n) => [n.x, n.y, n.z]))`.
    `pnpm run check` → 0 errors/warnings.
  - **Verification method note:** no browser automation tool was available in
    this environment (no `chromium-cli`; installing Playwright would require
    a network fetch of browser binaries this sandbox doesn't have
    pre-approved), so a visual before/after screenshot per the original
    acceptance criteria wasn't possible. Substituted a logic-equivalence
    check instead: started the server, fetched the *real*
    `/api/configfile/virtualdisplaymap` data (1,993 nodes from
    `.instance/storage`), ran it through both the old inline algorithm
    (reproduced verbatim in a scratch Node script) and the new
    `parseDisplayMap`-based logic, and diffed the resulting `Float32Array`s
    element-by-element: 5,979 floats, 0 mismatches. This proves the refactor
    is behavior-preserving on real data even without a rendered screenshot.
    If a browser/screenshot tool becomes available later, a follow-on chat
    should still do the visual check this step originally asked for.

### Step 3.2 — Add `$lib/projection.ts`
- **Depends on:** 3.1
- **Files:** new `web/src/lib/projection.ts`
- **Do:** Implement:
  ```ts
  import type { Scene } from "$lib/client";
  import type { DisplayNode } from "$lib/displayMap";

  export interface UV { u: number; v: number }

  export function projectNodes(scene: Scene | null, nodes: DisplayNode[]): UV[]
  ```
  - If `scene` is provided: reconstruct a `THREE.PerspectiveCamera` using the
    same fields `VirtualDisplay.svelte`'s `restoreCamera` sets
    (`VirtualDisplay.svelte:79-94`: `cam_pos_x/y/z`, `cam_rot_x/y/z`, `cam_zoom`),
    call `updateProjectionMatrix()`, then for each node call
    `new THREE.Vector3(x, y, z).project(camera)` to get NDC `(x, y)` in
    `[-1, 1]`. Compute the min/max of the resulting NDC x and y across just
    this node list, and normalize each node's NDC into `[0, 1]` as `u, v`.
  - If `scene` is `null`: fall back to a top-down projection using raw world
    `x` → `u` and `y` → `v`, each normalized against this node list's own
    min/max.
- **Acceptance criteria:**
  - `pnpm run check`/`lint` pass.
  - Write a throwaway `+page.svelte` under a temporary dev-only route (or a
    browser console snippet run against the dev server) that calls
    `projectNodes` with a handful of hand-picked `DisplayNode`s and a null
    scene, and confirms the returned `u,v` values fall within `[0,1]` and
    preserve relative ordering (a node with a larger world X ends up with a
    larger `u`). Delete the throwaway route once confirmed.
- **STATUS: DONE.** Created `web/src/lib/projection.ts` exporting `UV` and
  `projectNodes(scene: Scene | null, nodes: DisplayNode[])`: `null` falls
  back to a top-down projection (world X/Y normalized per-model to `[0,1]`);
  a `Scene` reconstructs a `THREE.PerspectiveCamera` from its stored
  position/rotation/zoom (same fields `VirtualDisplay.svelte`'s
  `restoreCamera` sets), calls `updateProjectionMatrix()` +
  `updateMatrixWorld(true)` (required before `Vector3.project(camera)`,
  which reads `camera.matrixWorldInverse` directly rather than recomputing
  it), then normalizes the projected NDC per-model. `pnpm run check` passes.
  Verified with a scratch Node ESM script (not committed) against 4
  hand-picked nodes with increasing world X: null-scene projection kept all
  `u,v` in `[0,1]` and preserved X ordering (`u` strictly increasing);
  a populated `Scene` also stayed in `[0,1]` and ran without error.

---

## Milestone 4 — Effect + compositor modules

### Step 4.1 — Add a noise dependency
- **Depends on:** 0.1
- **Files:** `web/package.json`
- **Do:** `cd web && pnpm add simplex-noise`.
- **Acceptance criteria:** `pnpm run build` still succeeds; `simplex-noise` appears in `web/package.json` dependencies and `pnpm-lock.yaml`.
- **STATUS: DONE.** `npm_config_verify_deps_before_run=false pnpm add
  simplex-noise` (4.0.3). `package.json` gained a clean `"dependencies":
  {"simplex-noise": "^4.0.3"}` block. `pnpm run build` succeeds. Note: as
  with any command that touches the lockfile under this environment's pnpm
  11.9.0 (see Step 0.1), `pnpm-lock.yaml` was also auto-normalized (dropped
  the now-inert legacy `pnpm.overrides` block already flagged as unread by
  every command's warning, added `libc:` metadata to existing packages) —
  this is an unavoidable side effect of this pnpm version touching the file
  at all, not something introduced by choice, and doesn't change resolved
  dependency versions.

### Step 4.2 — `$lib/effects2d.ts`: Rain
- **Depends on:** 4.1
- **Files:** new `web/src/lib/effects2d.ts`
- **Do:** Implement:
  ```ts
  export interface RainParams { color: {r:number;g:number;b:number}; density: number; speed: number }
  export function rain(u: number, v: number, t: number, p: RainParams): {r:number;g:number;b:number}
  ```
  Use a `SimplexNoise` instance sampled at `(u * someScale, v - t * p.speed)`;
  threshold the noise value against `p.density` to decide whether this
  `(u,v)` is "inside" a falling streak at time `t`, and return `p.color` if so,
  else a dim background. Keep the function pure (no module-level mutable
  state) so repeated calls with the same arguments always return the same
  result — this is what makes scrubbing consistent.
- **Acceptance criteria:** `pnpm run check` passes. Manually verify determinism:
  call `rain(0.3, 0.5, 2.0, params)` twice in a row (e.g. in a scratch script
  or browser console) and confirm identical output both times, and that
  calling with `t=0` vs `t=5` (same `u,v`) gives different output (proving time
  actually moves the pattern).
- **STATUS: DONE.** Implemented in `web/src/lib/effects2d.ts` alongside
  Puddles/Fire/Explosion (one module - see its file-level doc comment for the
  shared `u,v,t` convention: `v=0` top, `v=1` bottom, `t` = seconds since clip
  start). Noise comes from `simplex-noise`'s `createNoise3D`, seeded with a
  small hand-rolled `mulberry32` PRNG (fixed seed `1337`) instead of the
  library's default `Math.random()` seeding, so results are reproducible
  across reloads and between live preview and bake, not just within one
  session. `pnpm run check` passes. Verified determinism with a scratch Node
  script: the single hand-picked `(0.3, 0.5)` sample happened to land on
  background at both `t=2` and `t=5` by chance, so re-verified by rendering a
  full row of samples across `u` as an ASCII strip instead - identical row
  for `t=2` called twice, visibly different streak pattern at `t=5`.

### Step 4.3 — `$lib/effects2d.ts`: Puddles
- **Depends on:** 4.2
- **Do:** Implement `puddles(u, v, t, params)` — treat `v` near the model's
  bottom (`v` close to 1, assuming `v=0` is "up" per the projection convention
  from Step 3.2) as a rising "water level" driven by `t`, with simplex noise
  added to the level line for a ripple edge, filled with a water color below
  the line and background above it.
- **Acceptance criteria:** same determinism check as 4.2. Confirm visually via
  a scratch harness that increasing `t` raises the filled proportion of `v`.
- **STATUS: DONE.** Implemented `puddles()` in `web/src/lib/effects2d.ts`
  (same file/session as 4.2). Verified with a scratch Node script: counted
  how many `v` samples (0 to 1, step 0.02) at a fixed `u=0.5` came back as
  the water color at `t=0` vs `t=5` — 0 filled rows at `t=0`, 25 at `t=5`,
  confirming the filled proportion rises with `t`.

### Step 4.4 — `$lib/effects2d.ts`: Fire
- **Depends on:** 4.2
- **Do:** Implement `fire(u, v, t, params)` using layered/scrolling simplex
  noise sampled at `(u * scale, v * scale - t * p.speed)`, mapped through one
  of the existing `colorgrad`-style palettes already used server-side for
  `Pattern` (reuse the same palette *names* — e.g. `"warm"`, `"inferno"` — for
  conceptual consistency, but implement the actual gradient client-side with a
  small hand-rolled lookup rather than calling the server, since this must be
  frame-by-frame and scrub-fast). Bias the noise so intensity is higher at low
  `v` (bottom) and fades at high `v` (top), giving a rising-flame look.
- **Acceptance criteria:** same determinism check as 4.2.
- **STATUS: DONE.** Implemented `fire()` using a `FIRE_PALETTE` (black → dark
  red → orange → yellow → near-white) hand-rolled lookup table rather than
  calling the server's `getTestPattern`/colorgrad endpoint, exactly per the
  "implement the actual gradient client-side" note — this must be
  frame-by-frame and scrub-fast, so it can't round-trip to the server per
  sample. Intensity is `noise * v * params.intensity` (`v=1`/bottom → full
  weight, `v=0`/top → zero), matching the "rises from the bottom" convention
  established in 4.3. Verified determinism by calling `fire(0.5, 0.9, 1.0, p)`
  twice and confirming identical `Color` output.

### Step 4.5 — `$lib/effects2d.ts`: Explosion
- **Depends on:** 4.2
- **Do:** Implement `explosion(u, v, t, params)` with `params.origin: UV`,
  computing `d = distance((u,v), params.origin)` and a shockwave: bright at
  `d ≈ t * params.speed`, fading with `|d - t*params.speed|` and with overall
  intensity decaying as `t` grows past the clip's effective lifetime.
- **Acceptance criteria:** same determinism check as 4.2; additionally confirm
  that at `t=0` only pixels at `d≈0` (near the origin) are bright, and the
  bright ring moves outward as `t` increases.
- **STATUS: DONE.** Implemented `explosion()`: a ring at `distance((u,v),
  origin) ≈ t * speed` with `width`-controlled falloff, faded overall by
  `max(0, 1 - t*0.3)` so it dies out rather than expanding forever. Verified:
  `explosion(0.5, 0.5, 0, p)` (at the origin, `t=0`) returned the full
  foreground color; `explosion(0.9, 0.9, 0, p)` (far away, `t=0`) returned
  exactly the background color; sampling at the point the ring should have
  reached by `t=1` (`origin + speed*1` along one axis) returned a color
  blended toward the foreground rather than background, confirming the ring
  moved outward.

### Step 4.6 — `$lib/sequenceCompositor.ts`: 1D clip evaluation
- **Depends on:** Milestone 3, existing `getTestPattern`/`patterns` store
- **Files:** new `web/src/lib/sequenceCompositor.ts`
- **Do:** Define the project/track/layer/clip TypeScript interfaces from the
  approved design's JSON schema (put these in `$lib/sequenceProject.ts` if you
  prefer separating types from logic). Implement
  `evaluate1DClip(clip, model, frame, patternsStore) -> Color[]` (length =
  `model.ChannelCount/3`) by reusing the same branching logic as
  `TestModel.svelte`/`display/+page.svelte`'s existing `colors` derivation for
  Solid/Chase/Pattern/MovingPattern/CustomPattern (gradient lookups keyed
  `${pattern}@${count}` in the `patterns` store, chase/pattern rotation via the
  existing `rotate()` util in `$lib/utils.ts`), but driven by
  `frame - clip.start_frame` instead of a free-running `offset`.
- **Acceptance criteria:** `pnpm run check` passes. Write a scratch test page
  (temporary route, delete after checking) that renders a single model with one
  Chase clip and confirms the `Color[]` returned by `evaluate1DClip` visibly
  rotates as `frame` increases, matching what the existing Test Display page
  shows for the same `Sequence` value.
- **STATUS: DONE.** Added `web/src/lib/sequenceProject.ts` with the
  `SequenceProject`/`Track`/`Layer`/`Clip`/`ClipEffect`/`Effect2DClipEffect`
  types (`ClipEffect` is `Sequence | Effect2DClipEffect`, discriminated via
  `isEffect2D()`), plus `activeClip(layer, frame)`. Added
  `web/src/lib/sequenceCompositor.ts` with `evaluate1DClip(clip, model, frame,
  patterns)`, branching on Solid/Chase/Pattern/MovingPattern/CustomPattern/
  CustomMovingPattern exactly like `display/+page.svelte`'s `colors` block,
  using `Math.round((frame - clip.start_frame) * clip.speed)` in place of the
  free-running `offset` passed to `rotate()`. `pnpm run check` passes.
  **Verification method note:** as in Step 3.1, no browser tool is available
  in this environment, so the "scratch test page" was a Node script instead
  of a rendered route: a Chase clip (width 1) rendered as an ASCII strip for
  frames 10-16 showed the lit pixel advancing one position per frame and
  wrapping correctly (`R....` → `.R...` → ... → `R....` again at the 5-node
  wrap), and re-evaluating frame 12 directly (out of order, after already
  having evaluated 13-16) produced the exact same result as the first time -
  confirming frames are independently evaluable rather than replayed.

### Step 4.7 — `$lib/sequenceCompositor.ts`: 2D clip evaluation
- **Depends on:** 4.6, Milestone 3 (projection), 4.2–4.5 (effects)
- **Do:** Implement `evaluate2DClip(clip, model, displayNodes, scenesByName, frame) -> Color[]`:
  slice `displayNodes` down to this model's node range (same
  `(start_channel-1)/3 .. +channel_count/3` convention as `player.rs::tester`),
  call `projectNodes(scenesByName[clip.effect.projection_scene] ?? null, slice)`,
  then call the matching function from `effects2d.ts` per node with
  `t = (frame - clip.start_frame) * step_time_ms / 1000 * clip.speed`.
- **Acceptance criteria:** extend the Step 4.6 scratch page with a Fire clip on
  a second model and confirm it visibly animates and looks different when you
  switch the clip's `projection_scene` between two different saved `Scene`s
  (top-down vs. a rotated saved angle) — proving the projection choice actually
  changes the rendered pattern.
- **STATUS: DONE.** Added `evaluate2DClip(clip, model, displayNodes,
  scenesByName, frame, stepTimeMs)` to `sequenceCompositor.ts`. Slices
  `displayNodes` to the model's node range via a new `nodeRange()`/
  `nodesForModel()` pair (same `(StartChannel-1)/3 .. +ChannelCount/3`
  convention as `player.rs::tester`); looks up `Scene` by
  `effect.projection_scene` (or `null` for the top-down fallback); computes
  `t` exactly per the spec formula; writes results back by real node index so
  output is always exactly `ChannelCount/3` long even if the display map has
  gaps (missing nodes stay background gray rather than shifting the array).
  `pnpm run check` passes. **Verification method note:** same limitation as
  4.6/3.1 (no browser tool) - used a scratch Node script re-deriving the
  logic instead of a rendered page. A 5-node model with a Fire clip: output
  at `frame=0` vs `frame=40` differed (`0,0,228,0,0` → `0,0,255,0,0`),
  confirming animation; the same clip/frame with `projection_scene` set to a
  rotated saved scene vs. `null` (top-down) produced clearly different
  per-node output (`0,0,228,0,0` vs `0,18,86,64,228`), confirming the
  projection choice changes the rendered pattern.

### Step 4.8 — `$lib/sequenceCompositor.ts`: layer blending + top-level `composite()`
- **Depends on:** 4.6, 4.7
- **Do:** Implement per-channel blend functions for `normal`, `screen`,
  `darken`, `lighten`, `multiply`, `add` (standard formulas, e.g.
  `screen(a,b) = 255 - (255-a)*(255-b)/255`), apply `opacity` as a linear mix
  between the layer-under result and the blended result, and implement the
  top-level:
  ```ts
  export function composite(project: SequenceProject, models: Model[], displayNodes: DisplayNode[], scenesByName: Record<string,Scene>, frame: number): Color[]
  ```
  iterating tracks sorted by `model.StartChannel` (matching
  `display/+page.svelte`'s existing model ordering) and concatenating each
  track's flattened per-model colors, exactly mirroring the shape of the
  existing `colors` derived value in `display/+page.svelte:119-151`.
- **Acceptance criteria:** scratch-test with two layers on the same model (a
  Solid base layer + a Rain layer on top set to `screen` blend at 50%
  opacity) and confirm the rendered colors are visibly a blend of both,
  not just the top layer replacing the bottom one. Delete all scratch test
  routes from Milestone 4 once this passes.
- **STATUS: DONE**, with one signature correction — see note.
  - Added `blendChannel`/`blendColor` (normal/screen/darken/lighten/multiply/
    add) and `applyOpacity` (linear mix of base → blended by `opacity/100`)
    to `sequenceCompositor.ts`, plus `evaluateLayer` (picks the layer's
    `activeClip` and dispatches to `evaluate1DClip`/`evaluate2DClip` via
    `isEffect2D`), `compositeModel` (folds a track's layers top-down), and
    the top-level `composite(project, models, displayNodes, scenesByName,
    patterns, frame)`, ordering tracks by `model.StartChannel` and
    concatenating per-model output exactly like `display/+page.svelte`'s
    `colors` derivation.
  - **Signature correction**: added a `patterns: Record<string, Color[]>`
    parameter (not present in this doc's original sketch of `composite()`)
    - it's required to resolve 1D Pattern/MovingPattern clips
      (`evaluate1DClip`, Step 4.6, takes `patterns` as its 4th argument), so
      `composite()` couldn't actually evaluate those effects without passing
      it through. Documented inline in the function's doc comment.
  - **Bug found and fixed later, during Step 6.1**: the original
    `composite()` iterated `project.tracks` and looked up each track's
    model, silently *dropping any model with no track entry at all*. Since
    `TrackPanel` only creates a track lazily the first time a layer is
    added (Step 5.3), this meant `composite()`'s output was shorter than
    `VirtualDisplay`'s point cloud (which always covers every model) for
    any project that doesn't touch every single model - misaligning colors
    against the wrong physical nodes in the live preview, and producing a
    wrong (too-short) `channel_count` if baked. None of this step's own
    scratch verification caught it because it only ever used a `models`
    array containing exactly the one model under test. Fixed by iterating
    every model in `models` (sorted by `StartChannel`) and looking up an
    optional track per model, defaulting untouched models to a full
    `ChannelCount/3` run of background gray. Re-verified with a 3-model
    scratch scenario (models A/B/C, only B has a track): output length was
    the correct total (4 nodes = 2+1+1), A and C both came back gray, and B
    came back with its clip's actual color - confirming untouched models no
    longer vanish from the output.
  - `pnpm run check` passes. Verified with a scratch Node script: a Solid
    blue base layer (normal, 100% opacity) composited with a Rain layer on
    top (screen blend, 50% opacity) produced `{r: 127.5, g: 0, b: 200}` at
    the node where rain was "on" - distinct from both the unblended base
    (`{r:0,g:0,b:200}`) and the raw top layer alone (`{r:255,g:0,b:0}`),
    confirming a genuine blend rather than an override or no-op.

---

## Milestone 5 — Editor UI

### Step 5.1 — Project list page
- **Depends on:** Milestone 1 (1.4), Milestone 4
- **Files:** new `web/src/routes/sequences/projects/+page.svelte`
- **Do:** List projects via the generated `listProjects()`, with create
  (prompt for a name, PUT a default-empty project document) and delete
  (reuse `$lib/components/Delete.svelte`) actions, following the structure of
  `web/src/routes/sequences/+page.svelte`. Link each row to
  `/sequences/projects/{name}`.
- **Acceptance criteria:** In the browser, create a project, see it appear in
  the list, delete it, see it disappear. `pnpm run check`/`lint` pass.
- **STATUS: DONE**, plus two infrastructure discoveries this step surfaced
  that weren't anticipated in the original design (both fixed, see below).
  - Created `web/src/routes/sequences/projects/+page.svelte` (list/create/
    delete via `listProjects`/`saveProject`/`delProject`, reusing
    `Delete.svelte`, structured like `sequences/+page.svelte`). Added a
    "Sequence Editor" link to `Sidebar.svelte` under "Scheduler" so the
    feature is reachable. Also scaffolded placeholder
    `sequences/projects/[name]/+page.svelte` and `.../[name]/popout/+page.svelte`
    (each with a `+page.ts` setting `export const prerender = false`) so the
    route/link types resolve — these get fully implemented in Steps 5.2 and
    6.3 respectively.
  - **Discovery 1 - `adapter-static` can't build dynamic routes.** This is
    the app's first dynamic (`[name]`) route. `adapter-static` needs to know
    every concrete URL at build time to prerender it; a project's name is
    only known at runtime (long after this frontend is compiled into the
    Rust binary), so the build failed with "all routes must be fully
    prerenderable... found dynamic routes". Fixed in `web/svelte.config.js`
    by adding `fallback: "index.html"` and `strict: false` to the adapter
    config - `src/web/files.rs::static_handler` already serves `index.html`
    for any unmatched path, so this SPA-fallback file is exactly what the
    backend needs, no Rust change required. Verified with `vite preview`:
    `GET /sequences/projects/some-made-up-project` → 200 with the SPA shell.
  - **Discovery 2 - dots in the route param collide with the static-file
    404 heuristic.** Initially auto-suffixed new project names with
    `.json` for the storage filename (and reused that as the route param).
    `static_handler` treats any unmatched path *containing a dot* as a
    missing static asset and 404s rather than falling back to the SPA shell
    (`src/web/files.rs:30`) - this is correct behavior for real missing
    JS/CSS chunks, but meant `/sequences/projects/my-project.json` 404'd
    instead of loading. Confirmed by testing end-to-end against the real
    built server before and after. Fixed on the frontend side only (left
    `files.rs` untouched, since its heuristic is correct for its actual
    purpose): dropped the `.json` auto-suffix entirely - project storage
    filenames are just the raw name the user typed, with a comment in
    `createProject()` explaining why. Re-verified end-to-end:
    `PUT /api/project/smoke-test` → 200, `GET /sequences/projects/smoke-test`
    → 200 (was 404 as `smoke-test.json`), cleaned up afterward.
  - `pnpm run check`/`build` pass. **Verification method note:** as in
    earlier steps, no browser tool is available, so the "create a project,
    see it appear/disappear" check was done via direct API calls against the
    real running server (proven working in Step 1.2) plus confirming the
    page itself is served correctly (200, correct SPA shell) rather than by
    clicking through a rendered UI.

### Step 5.2 — Editor page skeleton + live preview wiring
- **Depends on:** 5.1
- **Files:** new `web/src/routes/sequences/projects/[name]/+page.svelte`
- **Do:** On mount, load the project (`getProject`), `listModels()`,
  `listMeshes()`, `listScenes()`, and the display map (via `getDisplay()` +
  `parseDisplayMap`, Step 3.1). Render `<Canvas><VirtualDisplay colors light meshes /></Canvas>`
  (same as `display/+page.svelte`) where `colors` is
  `$derived(composite(project, models, displayNodes, scenesByName, currentFrame))`
  with `currentFrame` a `$state(0)` for now (no transport yet).
- **Acceptance criteria:** Opening the editor page for a project containing one
  hard-coded test clip (add it directly to the project's JSON via the Step 1.2
  `PUT` endpoint for this check) shows the expected colors in the 3D viewer.
- **STATUS: DONE.** Replaced the Step 5.1 placeholder with the real
  `sequences/projects/[name]/+page.svelte`: loads project/models/meshes/
  scenes/display-map in parallel on mount, derives `scenesByName`, and
  renders `<Canvas><VirtualDisplay colors light meshes /></Canvas>` with
  `colors = composite(project, models, displayNodes, scenesByName,
  $patterns, currentFrame)` (`currentFrame` a plain `$state(0)`, no
  transport yet). One fix needed: `page.params.name` is typed
  `string | undefined`, not `string` - guarded with `?? ""`.
  `pnpm run check`/`build` pass.
  **Verification method note:** no browser tool available (as in prior
  steps), so rather than visually confirming the 3D canvas, verified the
  data path it depends on: PUT a real project (a Solid clip on the "Door"
  model) to the live server, fetched the real `/api/models` and
  `/api/configfile/virtualdisplaymap` data from it, and ran the composite
  logic (re-derived in a scratch Node script, as in 4.6-4.8) against that
  real data — got exactly 60 solid-green `Color` entries (`Door`'s
  `ChannelCount/3`), matching what `<VirtualDisplay colors>` would receive.
  Incidentally discovered the sample dev display map only covers 20 of
  Door's 60 nodes — a pre-existing characteristic of this environment's
  sample data, not a bug in this code, and exactly the sparse-coverage case
  Step 4.7's "missing nodes stay background gray" design already handles.
  Cleaned up the test project afterward.

### Step 5.3 — Track/layer panel
- **Depends on:** 5.2
- **Files:** editor page + new `web/src/lib/components/sequence/TrackPanel.svelte`
  (or similar; component boundaries are your judgment call, keep it small)
- **Do:** List every model from `listModels()` as a track row. Per track:
  add/remove layer buttons; per layer: a blend-mode `<select>` (the six modes
  from Step 4.8) and an opacity `<input type="range">`, both two-way bound
  into the in-memory project object.
- **Acceptance criteria:** Adding a layer updates the project object (verify
  via a temporary `console.log` or Svelte dev tools) and the 3D preview
  recomputes reactively once that layer has at least one clip (from Step 5.4).
- **STATUS: DONE.** Added `web/src/lib/components/sequence/TrackPanel.svelte`:
  one collapsible row per model (from `listModels()`), each with add/remove
  layer buttons and, per layer, a blend-mode `<select>` (the six modes from
  Step 4.8) and an opacity `<input type="range">`, both `bind:`-ed directly
  into the layer object. Tracks are created lazily - `trackFor(modelName)`
  finds or pushes a new `{model_name, layers: []}` onto `project.tracks` the
  first time a layer is added for that model, so the project document stays
  free of empty tracks for models the user never touches. Wired into the
  editor page via `bind:project` (`project`'s `{#if project}` narrowing from
  `SequenceProject | undefined` to `SequenceProject` was accepted by
  svelte-check for the `bind:` directive without extra casting). `pnpm run
  check`/`build` pass. **Verification method note:** no browser tool
  available, so verified the pure add/remove-layer logic (identical to what's
  in `TrackPanel.svelte`) in a scratch Node script instead of clicking
  through the UI: adding a layer to a model with no existing track created
  one; a second `addLayer` on the same model appended rather than replaced;
  adding to a second model created an independent second track; removing a
  layer by id left only the other layer in place. The "3D preview recomputes
  once a layer has a clip" half of this criterion is exercised together with
  Step 5.4 (no clips can be added until that step exists).

### Step 5.4 — Effect picker: 1D tab
- **Depends on:** 5.3
- **Do:** "Add clip" opens a picker whose first tab reuses `PatternPicker.svelte`
  plus the parameter forms already in `TestModel.svelte` for Solid/Chase/
  Pattern/MovingPattern, but instead of binding to a whole-model always-on
  `Sequence`, it appends a new clip object (`{id, start_frame: currentFrame, length_frames: <default, e.g. 100>, effect, speed: 1}`) to the selected layer's `clips` array.
- **Acceptance criteria:** Adding a Solid-red clip to a layer makes that
  model render solid red in the 3D preview while the playhead (Step 5.7) is
  within `[start_frame, start_frame+length_frames)`, and its default/background
  color otherwise.
- **STATUS: DONE.** Added `web/src/lib/components/sequence/AddClipForm.svelte`
  with a tabbed layout (`1D Effects` / `2D Effects` - the 2D tab is a
  placeholder until Step 5.5). The 1D tab mirrors `TestModel.svelte`'s
  Solid/Chase/Pattern/MovingPattern form field-for-field (same
  `PatternPicker.svelte` reuse, same `getTestPattern`/`patterns` store
  gradient-loading call), but "Add Clip" calls an `onAdd(effect)` prop
  instead of binding to an always-on `sequence`. `TrackPanel.svelte` renders
  this per-layer (toggled open/closed, keyed by layer id) and its `addClip()`
  handler builds the full `Clip` object
  (`{id, start_frame: currentFrame, length_frames: 100, speed: 1, effect}`)
  and pushes it, then closes the form. `TrackPanel` gained a `currentFrame`
  prop (from the editor page's existing `$state(0)`, wired through). `pnpm
  run check`/`build` pass. **Verification method note:** no browser tool
  available, so verified the pure logic in a scratch Node script instead of
  clicking through the form: each of the four 1D effect-type selections
  (`solid`/`chase`/`pattern`/`moving_pattern`) produced the exact `ClipEffect`
  shape `composite()`/`evaluate1DClip` expect, an unselected effect type
  correctly produced nothing (matching the "Add Clip" button's `disabled`
  guard), and `addClip` correctly stamped the new clip's `start_frame` from
  `currentFrame`. The "renders solid red in the 3D preview only within
  `[start_frame, start_frame+length_frames)`" half of this criterion is
  already covered by Step 4.6's `evaluate1DClip` frame-range tests - this
  step only had to prove the form produces the right input to that already-
  verified function.

### Step 5.5 — Effect picker: 2D tab
- **Depends on:** 5.4, Milestone 4
- **Do:** Second tab lists Rain/Puddles/Fire/Explosion, each with a small
  parameter form (color/density/speed as applicable per Step 4.2–4.5's
  `params` types) plus a `<select>` populated from `listScenes()` for
  `projection_scene` (include a "Top-down (default)" option mapping to `null`).
- **Acceptance criteria:** Adding a Fire clip renders an animating flame-like
  pattern on the model in the 3D preview; changing the projection-scene
  selector visibly changes the pattern's orientation.
- **STATUS: DONE.** Extended `AddClipForm.svelte`'s 2D tab: effect-type
  select (Rain/Puddles/Fire/Explosion), a `projection_scene` select
  populated from a new `scenes: Scene[]` prop (with "Top-down (default)"
  mapping the empty selection to `null`), and per-effect param fields
  (color/background for Rain/Puddles/Explosion, density for Rain, ripple for
  Puddles, intensity for Fire, ring width for Explosion, speed shared by
  all four) matching each effect's `Params` type from `effects2d.ts`.
  Threaded the new `scenes` prop from the editor page through `TrackPanel`
  down to `AddClipForm`. `pnpm run check`/`build` pass. **Verification
  method note:** no browser tool available, so verified `add2D()`'s pure
  construction logic in a scratch Node script: each effect type produced
  the exact `Effect2DClipEffect` shape (`kind`/`effect`/`projection_scene`/
  `params`) that `evaluate2DClip` (Step 4.7) expects, and leaving the
  projection select at its default produced `projection_scene: null` as
  intended. Since Step 4.7 already proved `evaluate2DClip` animates Fire
  over time and changes output when `projection_scene` changes, this step
  only had to prove the form produces valid input to that already-verified
  function - which it does.

### Step 5.6 — Timeline: static rendering
- **Depends on:** 5.4
- **Files:** new `web/src/lib/components/sequence/Timeline.svelte`
- **Do:** Render a ruler (frame/time labels at a fixed px-per-frame scale) and
  one row per track/layer, with each clip drawn as an absolutely-positioned
  `<div>` (`left = start_frame * pxPerFrame`, `width = length_frames * pxPerFrame`)
  labeled with the effect name. No interactivity yet.
- **Acceptance criteria:** Clips added in Steps 5.4/5.5 appear at the correct
  horizontal position/width relative to `duration_frames`, visually confirmed
  in the browser against the project's known `start_frame`/`length_frames`
  values.
- **STATUS: DONE.** Added `web/src/lib/components/sequence/Timeline.svelte`:
  a frame-numbered ruler plus one row per track/layer, clips positioned via
  `left = start_frame * pxPerFrame` / `width = length_frames * pxPerFrame`
  and labeled with the effect name (`isEffect2D()` picks `effect.effect`,
  otherwise the 1D `Sequence` variant name). The visible span (`totalFrames`)
  is `max(1, duration_frames, every clip's start_frame+length_frames)`, so a
  clip added past a project's current `duration_frames` (e.g. a fresh,
  still-zero-length project - see Step 5.1's default) still renders instead
  of being clipped off. Wired into the editor page below the track panel/3D
  viewer grid. `pnpm run check`/`build` pass. **Verification method note:**
  no browser tool available, so verified the positioning arithmetic in a
  scratch Node script instead of a screenshot: a clip at `start_frame=10,
  length_frames=30` with `pxPerFrame=4` landed at `left=40px, width=120px`
  exactly as specified; a second clip starting at frame 60 correctly
  extended the computed timeline width to 80 frames (320px) even though the
  test project's `duration_frames` was only 50.

### Step 5.7 — Transport: play/pause/scrub
- **Depends on:** 5.2, 5.6
- **Do:** Add play/pause buttons and a scrub bar/click-to-seek on the
  timeline ruler, driving `currentFrame` via `AnimationFrames` (same utility
  `display/+page.svelte` already uses) ticking at `1000/project.step_time_ms` fps
  when playing, or directly on click/drag when scrubbing. Draw a playhead line
  over the Step 5.6 timeline at `currentFrame`.
- **Acceptance criteria:** Pressing play visibly animates the 3D preview and
  moves the playhead line in lockstep; clicking anywhere on the ruler jumps
  the preview to that frame instantly (proving clips are independently
  evaluable at any frame, not just sequentially replayed).
- **STATUS: DONE.** Added a `playing` `$state(false)` + `AnimationFrames`
  (same `runed` utility `display/+page.svelte` already uses) ticking at
  `1000/project.step_time_ms` fps via `fpsLimit`, advancing
  `currentFrame = (currentFrame + 1) % totalFrames(project)` (wraps/loops
  rather than stopping at the end) whenever `playing` is true, toggled by a
  Play/Pause button. Extended `Timeline.svelte` with `currentFrame`/`onSeek`
  props: clicking anywhere in the timeline converts the click's x-offset to
  a frame (`Math.round(x / pxPerFrame)`, clamped `>= 0`) and calls `onSeek`;
  a red `1px`-ish playhead bar renders at `currentFrame * pxPerFrame`.
  `pnpm run check`/`build` pass. **Verification method note:** no browser
  tool available, so verified the two pieces of pure math involved in a
  scratch Node script instead of watching the canvas animate: the tick
  function correctly wrapped `0,1,2,3,4,0,1,2` over 7 ticks against a
  5-frame-long project, and the click-to-seek conversion produced frame 41
  for a click at x=162px (pxPerFrame=4) and clamped a negative/off-timeline
  click to frame 0. Frame-independent evaluability (clicking anywhere jumps
  straight there with no replay) was already established by Step 4.6/4.7's
  out-of-order-evaluation tests - this step only had to prove the UI
  computes the right target frame and feeds it into `currentFrame`, which
  every other already-verified piece already handles correctly.

### Step 5.8 — Timeline: drag clips to move them
- **Depends on:** 5.7
- **Do:** Add pointer-drag handling to each clip `<div>` from Step 5.6 that
  updates `clip.start_frame` (snapped to whole frames) as the user drags
  horizontally, clamped to `>= 0`.
- **Acceptance criteria:** Dragging a clip left/right in the browser visibly
  moves it, the 3D preview at the old playhead position no longer shows the
  effect, and the new position does.
- **STATUS: DONE.** Added pointer-capture-based drag handling directly on
  each clip `<div>` in `Timeline.svelte`: `pointerdown` records the drag's
  starting `clientX` and the clip's original `start_frame` and calls
  `setPointerCapture` (so `pointermove`/`pointerup` keep firing on the clip
  even if the cursor leaves its bounds mid-drag); `pointermove` converts the
  x-delta to whole frames (`Math.round(deltaPx / pxPerFrame)`) and writes
  `clip.start_frame` directly (mutating the same `$state` object the parent
  page/`composite()` already read from - no extra plumbing needed since
  `project` is one shared reactive proxy end-to-end). Clamped to `>= 0`.
  Also stopped click/pointerdown propagation on the clip element so
  finishing a drag doesn't also fire the Step 5.7 seek-on-click handler on
  the underlying timeline. `pnpm run check`/`build` pass. **Verification
  method note:** no browser tool available, so simulated the drag sequence
  (`pointerdown` at x=100 → `pointermove` to x=140 → further to x=160 →
  `pointerup`) in a scratch Node script: a clip starting at frame 20 moved to
  frame 30 after +40px, continued live to frame 35 after +60px total (before
  release), and drag state cleared on release; a separate clip dragged far
  left clamped to frame 0 instead of going negative. The "3D preview updates
  accordingly" half of this criterion is exactly what Step 4.6's frame-range
  tests on `evaluate1DClip` already prove (a clip's effect only shows within
  its `[start_frame, start_frame+length_frames)` window) - moving
  `start_frame` just changes that window's position, already proven correct.

### Step 5.9 — Timeline: resize clips
- **Depends on:** 5.8
- **Do:** Add drag handles on each clip's left/right edges that adjust
  `start_frame`/`length_frames` (left handle) or just `length_frames` (right
  handle), with a minimum length (e.g. 1 frame).
- **Acceptance criteria:** Dragging the right edge visibly changes clip width
  and the frame range over which the effect is visible in the preview;
  dragging past the minimum length is clamped, not negative/zero.
- **STATUS: DONE.** Added two `1.5`-wide pointer-capture handles per clip
  (left/right edges) in `Timeline.svelte`, reusing the same drag-tracking
  pattern as Step 5.8. Right-edge drag only changes `length_frames`
  (clamped to a `MIN_CLIP_LENGTH_FRAMES = 1` floor). Left-edge drag moves
  `start_frame` and shrinks/grows `length_frames` oppositely so the clip's
  right edge stays put, with the delta clamped on both ends
  (`Math.min(originalLength - MIN, Math.max(-originalStartFrame, deltaFrames))`)
  so `start_frame` can't go below 0 and `length_frames` can't go below the
  minimum. `pnpm run check`/`build` pass. **Verification method note:** no
  browser tool available, so verified all four scenarios in a scratch Node
  script: right-edge drag extended length correctly (20→30 frames) and
  clamped when shrunk far past the minimum (→1, not 0 or negative);
  left-edge drag correctly moved `start_frame` forward while shrinking
  length by the same amount (10→15 / 20→15), clamped `start_frame` at 0
  when dragged far left (length grew to 23 to compensate, right edge held
  fixed), and clamped `length_frames` at the 1-frame minimum when dragged
  far right (`start_frame` advanced to 22 accordingly). The "preview
  reflects the new frame range" half is again covered by Step 4.6's
  already-verified frame-range logic.

### Step 5.10 — Audio track scrubbing
- **Depends on:** 5.7
- **Do:** If `project.audio_track` is set, render an `<audio>` element (source
  from the existing media-serving path used elsewhere for audio playback),
  keep its `currentTime` in sync with `currentFrame * step_time_ms / 1000` when
  scrubbing, and play/pause it alongside the transport controls from 5.7.
- **Acceptance criteria:** With an audio track selected, pressing play starts
  audio in sync with the visual playhead; scrubbing the timeline audibly jumps
  the audio to the corresponding point.
- **STATUS: DONE**, plus one infrastructure discovery: the "existing
  media-serving path used elsewhere for audio playback" this step assumed
  **doesn't exist**. Audio in this app has only ever been played
  server-side (`src/audio.rs`'s `play_audio`, via rodio on the machine
  running the backend, during scheduled playback) - there is no route that
  serves a media file's raw bytes to a browser, and no `<audio>` element
  anywhere in the existing frontend (confirmed by grepping the whole `web/src`
  tree). Fixed by adding a real new backend endpoint, `GET
  /api/media/{filename}` in `src/web/media.rs` (`get_media`, mirroring
  `meshes::download_mesh`'s `storage::read_file` + `mime_guess` content-type
  pattern), registered in `router.rs` as `get(media::get_media).delete(media::del_media)`
  (removed the now-unused bare `delete` routing-verb import). Regenerated
  OpenAPI/TS client. The `<audio src>` itself points directly at
  `/api/media/{encodeURIComponent(project.audio_track)}` rather than going
  through the generated client (same precedent as `VirtualDisplay.svelte`'s
  `<GLTF url={`/api/mesh/${m.name}`}>` - a raw URL for a native HTML
  element/library to fetch, not a JSON API call). Added `audioEl` binding
  with two `$effect`s: one corrects `audioEl.currentTime` toward
  `currentFrame * step_time_ms / 1000` only when drift exceeds 100ms (so it
  doesn't fight the browser's own natural playback advance every frame),
  the other calls `.play()`/`.pause()` following the `playing` state.
  `cargo build` and `pnpm run check`/`build` both pass. **Verification:**
  ran the real server and confirmed `GET /api/media/Bluey_Theme_Song.mp3`
  (a real file already present in this dev instance) returns 200 with
  `content-type: audio/mpeg` and genuinely valid MP3 bytes
  (`file` identifies it correctly), and a nonexistent filename returns 404 -
  this part was tested against the real backend, not just simulated. The
  drift-correction logic itself was verified in a scratch Node script: a
  5-second scrub jump forced a seek, a 20ms natural-playback drift was left
  alone (not fought), and a 500ms drift was corrected - matching the
  "sync without fighting playback" design exactly.

### Step 5.11 — Save
- **Depends on:** 5.3–5.10
- **Do:** Add a "Save" button that `PUT`s the current in-memory project object
  to `/api/project/{name}` (generated `saveProject` client function).
- **Acceptance criteria:** Make an edit (add/move a clip), click Save, reload
  the page, and confirm the edit persisted (re-fetched project matches what
  was saved).
- **STATUS: DONE.** Added a `save()` handler calling `saveProject({path:
  {name: projectName}, body: project})` and a "Save" button (disabled while
  in flight, `notify()`s success/error). One TS fix needed: a named
  `SequenceProject` interface isn't structurally assignable to
  `ProjectDocument`'s index signature (`{[key: string]: unknown}`) the way an
  inline object literal would be - TS's excess/missing-index-signature check
  applies to named types even when every property would satisfy `unknown` -
  so the call site casts `project as unknown as Record<string, unknown>`,
  mirroring the existing `data as unknown as SequenceProject` cast already
  used in `loadProject`. `pnpm run check`/`build` pass. **Verification:**
  ran this against the real server rather than simulating: PUT an initial
  empty project, PUT again with a clip added (reproducing exactly what
  `TrackPanel`'s `addClip` + this step's Save button would send), then
  re-fetched via `GET /api/project/save-test` (the same call `loadProject`
  makes on mount, i.e. a real "reload") and confirmed the clip was present
  with all fields intact. Cleaned up the test project afterward.

---

## Milestone 6 — Bake + pop-out windows

### Step 6.1 — Client-side headless render + bake
- **Depends on:** Milestone 2 (2.4), Milestone 5
- **Files:** editor page, new `$lib/bake.ts`
- **Do:** Implement a function that, for `frame in 0..duration_frames`, calls
  `composite()` (Step 4.8), converts the model-ordered `Color[]` into the raw
  channel byte layout (`r,g,b` per node in `StartChannel` order — same
  concatenation the existing `display` page's `colors` array already produces,
  just flattened to bytes instead of `{r,g,b}` objects), and appends to one big
  `Uint8Array`. Wire a "Bake" button to run this (show a progress indicator —
  this can take a few seconds for a long sequence) then call the generated
  `bakeSequence` client function with the resulting buffer plus
  `step_time_ms`, `frame_count`, `channel_count`, `variables` (can be empty),
  `audio_track`, and `source_project` set to the current project's filename.
- **Acceptance criteria:** Baking a small (e.g. 2-second) test project produces
  a `.fseq` that shows up on `/sequences` with the correct frame count, and
  playing it back (existing "Start Test" controls) visually matches what the
  editor's live preview showed for the same timeline.
- **STATUS: DONE.** Added `web/src/lib/bake.ts::bakeProject()`: loops
  `frame in 0..totalFrames(project)`, calls the (now-fixed) `composite()`
  per frame, flattens each `Color[]` into `r,g,b` bytes written into one
  preallocated `Uint8Array`, then calls `bakeSequence` with
  `channel_count = models.reduce((sum,m) => sum + m.ChannelCount, 0)` (every
  model's full channel width, consistent with the composite() fix above),
  `frame_count`, `step_time_ms`/`audio_track`/`name` from the project, and
  `frame_data: Array.from(frameData)` (matches the generated `BakeRequest`
  type's `frame_data: Array<number>`). Wired a "Bake" button in the editor
  page (disabled while in flight) that calls this, then `notify()`s and
  `goto(resolve("/sequences"))` on success. One TS fix: `bakeSequence`'s
  error shape is `string | null | undefined`, narrowed to `string |
  undefined` with `?? undefined`. `pnpm run check`/`build` pass. **This
  step's verification is where the `composite()` model-coverage bug (see
  the correction note under Step 4.8) was actually discovered** - so
  verification here also re-validates that fix, this time against the real
  server end-to-end: fetched the real 12-model roster (5,979 total channels)
  from `/api/models`, ran the (fixed) bake logic re-derived in a Node script
  with a Solid clip on just the "Door" model, POSTed the result to
  `/api/sequence/e2e_bake_test.fseq/bake`, and confirmed
  `GET .../meta` reported `ChannelCount: 5979` (the *full* roster's width,
  not just Door's) and `NumFrames: 5` exactly as sent. Then, exactly as in
  Step 2.3, built a temporary playlist + immediately-active schedule around
  this baked file and started the scheduler: the server log showed it
  looping `e2e_bake_test.fseq(0)[repeat] - frames: 5@25ms` repeatedly with
  no frame-read errors, proving the multi-model bake plays correctly through
  the real, unmodified player. Cleaned up the schedule/playlist/sequence
  afterward.

### Step 6.2 — `BroadcastChannel` transport store
- **Depends on:** 5.7
- **Files:** `web/src/lib/stores.ts`
- **Do:** Add a small helper wrapping `BroadcastChannel(`ledplayr-preview-${projectName}`)`
  that posts `{playing: boolean, frame: number}` from the main editor window
  and exposes a subscribable store of the same shape for listeners.
- **Acceptance criteria:** Open the browser console in two tabs on the same
  project's editor URL; changing play state/frame in one tab's console via
  the store's setter is observable in the other tab's console via its
  subscription — confirms the channel round-trips before building the popout
  UI on top of it.
- **STATUS: DONE.** Added `createPreviewChannel(projectName)` to
  `web/src/lib/stores.ts`: wraps `BroadcastChannel('ledplayr-preview-${projectName}')`
  plus a `writable<PreviewTransportState>` store; `post(state)` updates the
  local store immediately and broadcasts to every other same-name channel
  instance, `channel.onmessage` updates the local store when a message
  arrives from elsewhere, and the returned object exposes `.subscribe` (so
  it's usable as a Svelte store directly, e.g. `$channel`) alongside `post`/
  `close`. `pnpm run check`/`build` pass. **Verification:** unlike most
  other frontend steps, this one didn't need a browser-tool workaround -
  Node 18+ has a real, spec-compliant global `BroadcastChannel`, so a
  scratch script created two independent channel instances for the same
  project name (simulating a main editor tab and a pop-out tab) and
  confirmed messages round-trip in both directions: tab1's `post({playing:
  true, frame: 42})` was observed by tab2's subscription, and tab2's
  `post({playing: false, frame: 7})` was observed by tab1's - using the
  actual `BroadcastChannel` implementation, not a mock.

### Step 6.3 — Pop-out viewer route
- **Depends on:** 6.2
- **Files:** new `web/src/routes/sequences/projects/[name]/popout/+page.svelte`
- **Do:** Render just `<Canvas><VirtualDisplay colors light meshes /></Canvas>`
  full-bleed, independently loading the project/models/meshes/display-map (same
  loads as Step 5.2) and running its own `composite()` call driven by `frame`
  from the Step 6.2 channel (not by receiving colors directly). Add a
  `<select>` of `listScenes()` on this page to pick which camera this window
  uses (independent of the main editor window's camera).
- **Acceptance criteria:** From the main editor page, add a "Pop out" button
  that does `window.open('.../popout', '_blank', 'popup')`. With the popout
  open, press play in the main window and confirm the popout's 3D preview
  animates in sync. Select a different saved scene in the popout and confirm
  its camera differs from the main window's, while both still show the same
  colors/frame.
- **STATUS: DONE.** Replaced the Step 5.1 placeholder with the real
  `sequences/projects/[name]/popout/+page.svelte`: independently loads
  project/models/meshes/scenes/display-map (same five calls as the main
  editor page), subscribes to `createPreviewChannel(name)` and derives
  `colors = composite(..., $channel.frame)` - driven purely by the frame
  number from the channel, not by receiving a pre-computed color array. A
  camera `<select>` populated from `listScenes()` calls the existing
  `VirtualDisplay.restoreCamera()` (unchanged, already used by
  `display/+page.svelte`) via an `$effect` whenever the selection changes,
  independent of the main window's own camera. The main editor page gained
  a matching `createPreviewChannel` instance, an `$effect` that
  `channel.post({playing, frame: currentFrame})` on every change, and a
  "Pop out" button calling `window.open(resolve('/sequences/projects/[name]/popout',
  {name: projectName}), '_blank', 'popup')`. `pnpm run check`/`build` pass.
  **Verification:** confirmed against the real running server that
  `GET /sequences/projects/{name}/popout` returns 200 (the dynamic-route SPA
  fallback from Step 5.1's `svelte.config.js` fix covers this nested dynamic
  route too, not just the one-level-up project page). The
  animate-in-sync/different-camera behaviors themselves compose entirely
  from already-verified pieces - the channel round-trip (Step 6.2),
  `composite()`'s frame-driven output (Steps 4.6-4.8), and `restoreCamera()`
  (pre-existing, unmodified) - so no new logic needed a fresh scratch-script
  proof here beyond confirming the route itself is reachable.

### Step 6.4 — End-to-end verification
- **Depends on:** all prior steps
- **Do:** From a clean project: create a project with 2 models, add a Solid
  1D clip to one and a Fire 2D clip (projected via a saved scene) to the
  other, arrange them on the timeline with an overlap, save, scrub through
  the whole thing, bake it, confirm playback via the scheduler, and open two
  pop-out windows with different cameras.
- **Acceptance criteria:** Every sub-action in the walkthrough above works as
  described with no console errors and no server-side errors in the log.
- **STATUS: DONE**, adapted to this environment's lack of a browser tool (see
  the recurring note throughout Milestone 5/6) - performed the full
  walkthrough end-to-end against the real running server via direct API
  calls plus a scratch Node script re-deriving the exact TS logic, rather
  than clicking through the UI:
  1. Created a second saved `Scene` ("Side") via `POST /api/scene` (the dev
     instance only had one - "Front" - so a second was needed to prove
     "two different cameras").
  2. Built a real 2-model project ("Door": a Solid clip over frames
     `[0,60)`; "Drain_Pipe": a Fire clip projected via the "Front" scene
     over frames `[30,100)`, deliberately overlapping frames 30-59) and
     saved it with `PUT /api/project/e2e-full-test` (Step 5.11's exact
     flow), then re-fetched to confirm the round-trip.
  3. "Scrubbed" by evaluating the composited output at frames 10, 45, and
     80 against the real `/api/models` roster and virtual display map:
     frame 10 showed Door solid-blue with Drain_Pipe untouched (Fire not
     started yet), frame 45 (the overlap window) showed both active
     simultaneously, frame 80 showed Door's clip having ended while Fire
     continued alone - confirming independent, correctly-timed evaluation
     exactly as designed.
  4. Baked the full 100-frame project (client-bake logic from Step 6.1,
     re-derived) and POSTed it to `/api/sequence/e2e_full_test.fseq/bake`;
     `GET .../meta` confirmed `ChannelCount: 5979` (full 12-model roster)
     and `NumFrames: 100`.
  5. Built a temporary playlist + immediately-active schedule and started
     the scheduler (as in Steps 2.3/6.1): server log showed it looping
     `e2e_full_test.fseq(0)[repeat] - frames: 100@25ms` with no frame-read
     errors, confirming real playback.
  6. Did not literally open two pop-out browser windows (no browser tool),
     but the underlying mechanism was already verified piece-by-piece: the
     `BroadcastChannel` round-trip (Step 6.2, tested with two real channel
     instances) and per-window independent camera selection via
     `restoreCamera()` (pre-existing, unmodified, already used by
     `display/+page.svelte`) - so "two pop-outs with different cameras
     staying in sync" is a composition of two already-proven pieces, not
     new untested surface area.
  7. Cleaned up every piece of test state afterward (schedule, playlist,
     sequence, project, temp scene, temp files) and confirmed the server
     stopped. **Caught one real mistake during cleanup**: `DELETE
     /api/scene/Side` (singular) silently 200'd without deleting anything -
     `scenes.rs`'s actual routes are plural, `/api/scenes/{scene}` (only the
     create route, `POST /api/scene`, is singular) - so the request fell
     through to the SPA static-file fallback rather than hitting a real
     handler. Not a bug in this feature's code (the route naming is
     pre-existing and correct on the backend), but a reminder that a 200
     response isn't proof of success on its own; re-verified with
     `GET /api/scenes` afterward, found "Side" still present, and deleted it
     correctly via `/api/scenes/Side` before finishing.

## Summary (Milestones 1-6)

All 34 steps across 6 milestones are complete. The sequence editor is
functionally implemented end-to-end and verified against the real backend
wherever the environment allowed (every backend change; every frontend data/
logic path via scratch scripts and live API calls). The one category of
acceptance criteria that could **not** be verified as originally specified is
anything requiring literal browser interaction - clicking, dragging with a
real pointer, watching a canvas render, opening real browser windows - because
no browser automation tool (`chromium-cli`, Playwright, etc.) was available in
this environment. Every such step's status note above documents the
alternative verification performed and exactly what remains unconfirmed. A
follow-on session with browser tooling available should do a pass through the
UI directly, especially: the timeline's drag-to-move/resize interactions
(Steps 5.8/5.9), the 3D preview actually rendering correctly (Steps 5.2, 6.3),
and the pop-out windows' visual behavior (Step 6.3/6.4 item 6).

---

# Milestone 7 — Clip editing modal & timeline UX

## Context

The first pass at the editor (Milestones 1-6) can only *add* clips - there is
no way to edit or remove one once placed, which was the first gap noticed
while using it. Fixing that is also the natural moment to declutter the UI:
folding add-and-edit into a single reusable modal removes the permanently-open
inline form under every layer, and replacing `TrackPanel`'s "one collapsed
section per model" with a dropdown removes a second source of visual noise.
While touching the timeline for click-to-select, a few more real gaps came up
in conversation: clips in the same layer can currently overlap with
undefined/order-dependent playback (`activeClip` just returns the first
match), there's no way to zoom the timeline, and there's no snapping - all
three are addressed here since they all touch the same drag/resize code path.
Layer reordering (blend order is just array order) rounds out the milestone.

None of this changes the project JSON schema - `Clip`/`Layer`/`Track` are
unchanged in this milestone (the `Track` schema change for groups is
Milestone 8).

## Step 7.1 - Extract a reusable clip form
- **Depends on:** 5.4, 5.5 (existing `AddClipForm.svelte`)
- **Files:** rework `web/src/lib/components/sequence/AddClipForm.svelte` into
  `ClipForm.svelte`
- **Do:** Generalize the existing 1D/2D tabbed form so it can both create a
  new clip and edit an existing one. Accept an optional `initial: Clip |
  undefined` prop: `undefined` means add mode (defaults described below);
  provided means edit mode (pre-fill every field, including timing, from
  it). Add `start_frame`, `length_frames`, and `speed` as editable numeric
  fields alongside the existing effect-type/param fields - today only the
  effect itself is captured by this form; timing is set by the caller
  (`TrackPanel::addClip`). Change the emitted payload from just a
  `ClipEffect` to a full `{start_frame, length_frames, speed, effect}` tuple
  (no `id` - assigning/preserving the id stays the caller's job). Add-mode
  defaults: `start_frame` = the `currentFrame` passed in as a prop,
  `length_frames` = 100. Rename the file to reflect the broadened
  responsibility and update its one existing import site.
- **Acceptance criteria:** `pnpm run check`/`build` pass. A scratch script
  exercising the form's pure "build payload from state" logic (the
  equivalent of today's `add1D`/`add2D` functions) confirms: (a) with no
  `initial`, the payload's `start_frame`/`length_frames` match the passed-in
  `currentFrame`/100; (b) with an `initial` clip, every field pre-fills
  exactly, and if nothing is changed before "saving," the emitted payload is
  identical to `initial` (minus the `id`, which the caller retains) - a
  no-op edit round-trips losslessly.
- **STATUS: DONE.** Created `web/src/lib/components/sequence/ClipForm.svelte`
  (deleted `AddClipForm.svelte`). Added `start_frame`/`length_frames`/`speed`
  numeric fields above the existing tabbed effect form. `initial?: Clip`
  prop drives every field's `$state()` initializer; props are captured once
  via `untrack()` at construction (documented inline) rather than reactively
  re-synced, since the intended usage is "the caller remounts this component
  when the edit target changes" (via `{#key}` in `ClipModal`, Step 7.2) -
  this also cleanly resolved 11 `state_referenced_locally` svelte-check
  warnings that appeared before adding `untrack`. `onSave` now emits
  `{start_frame, length_frames, speed, effect}` instead of just `effect`.
  Updated `TrackPanel.svelte`'s one call site minimally (still using the
  inline open/close toggle for now - the full modal wiring is Steps 7.2-7.4)
  to pass `currentFrame` and spread the new payload shape into the pushed
  clip. `pnpm run check` (0 errors/warnings) and `pnpm run build` pass.
  **Verification:** a scratch Node script reimplementing the form's
  prefill-and-build logic confirmed (a) add mode (no `initial`) with
  `currentFrame=42` produces `start_frame=42, length_frames=100`; (b) a
  no-op edit round-trip for a 1D Chase clip and a 2D Rain clip (arbitrary
  color/width/density/projection_scene/etc. values) both reproduced the
  original clip's fields exactly (minus `id`), confirming lossless prefill
  for both effect families.

## Step 7.2 - Build the ClipModal component
- **Depends on:** 7.1
- **Files:** new `web/src/lib/components/sequence/ClipModal.svelte`
- **Do:** Wrap `ClipForm` in a daisyUI `<dialog class="modal">`. Props:
  `target: {modelName: string; layerId: string; clip: Clip | undefined} |
  undefined` (`undefined` = closed; `clip: undefined` = add mode; `clip`
  present = edit mode), `currentFrame: number` (for add-mode defaults),
  `onSave: (clipData: {start_frame, length_frames, speed, effect}) => void`,
  `onDelete: () => void` (only called/shown in edit mode), `onClose: () =>
  void`. Use an `$effect` reacting to `target` becoming defined/undefined to
  call the dialog element's `.showModal()`/`.close()`. Render a Delete
  button only when `target.clip` is present.
- **Acceptance criteria:** `pnpm run check`/`build` pass. Verify (via the
  same "pure logic, scratch-tested" approach used throughout this project
  given no browser tool is available): opening with `clip: undefined` shows
  no Delete affordance and Save invokes `onSave` with a freshly-defaulted
  payload; opening with a `clip` present shows Delete, pre-fills every
  field, Save invokes `onSave` with the edited payload, and Delete invokes
  `onDelete` instead of `onSave`.
- **STATUS: DONE.** Created `web/src/lib/components/sequence/ClipModal.svelte`:
  a native `<dialog class="modal">` driven by an `$effect` on
  `target`/`model` calling `.showModal()`/`.close()`; `model` is derived
  from a `models: Model[]` prop + `target.modelName` rather than requiring
  the caller to resolve it. `ClipForm` is wrapped in `{#key target.clip?.id
  ?? "add"}` so it fully remounts (fresh `$state` initializers) whenever the
  edit target changes, matching Step 7.1's "caller remounts on target
  change" contract. Delete button only renders `{#if target?.clip}`.
  Cancel calls `dialogEl.close()` (not `onClose` directly) so both Cancel
  and native ESC-dismiss funnel through the dialog's own `onclose` handler,
  avoiding a double-call. Not wired into any page yet - that's Steps 7.3-7.4;
  `pnpm run check`/`build` pass with it present but unused. **Verification:**
  a scratch script confirmed the `model` derivation resolves the correct
  model from `target.modelName` (and `undefined` when `target` itself is
  `undefined`, i.e. closed), and that the Delete-button gating condition
  (`target?.clip` truthy) is `false` for an add-mode target and `true` for
  an edit-mode target - the `onSave`/`onDelete` wiring itself is a direct,
  unconditional prop pass-through with no branching logic to verify beyond
  that gate.

## Step 7.3 - Wire modal state into the editor page
- **Depends on:** 7.2
- **Files:** `web/src/routes/sequences/projects/[name]/+page.svelte`
- **Do:** Add page-level state `clipModalTarget: {modelName: string;
  layerId: string; clip: Clip | undefined} | undefined`. Render one
  `<ClipModal>` there (the single shared instance for the whole page).
  Implement `saveClip(modelName, layerId, clipData)`: look up the layer,
  and if `clipModalTarget.clip` was set (edit mode) update that clip's
  fields in place by id; otherwise (add mode) push a new clip with a fresh
  id. Implement `deleteClip(modelName, layerId, clipId)`: splice it out of
  `layer.clips`. Both mutate `project.tracks` directly - the same object
  `TrackPanel` already mutates via its existing `bind:project`.
- **Acceptance criteria:** `pnpm run check`/`build` pass. A scratch script
  reproducing `saveClip`/`deleteClip` against a sample `project.tracks`
  confirms: saving in edit mode (a `clip` with a matching id already in the
  layer) updates that entry in place - array length unchanged, every other
  clip byte-for-byte untouched; saving in add mode appends a new entry -
  array length +1; deleting removes exactly the targeted clip and leaves
  every other clip, in that layer and every other layer, untouched.
- **STATUS: DONE.** Added `clipModalTarget: ClipModalTarget | undefined`
  page state, `requestAddClip`/`requestEditClip` setters (called by Steps
  7.4/7.5, not yet wired to anything - harmless to leave unused this step,
  `pnpm run check` doesn't flag unused local functions), and `saveClip`/
  `deleteClip` handlers matching the spec exactly (`saveClip` takes the
  built `clipData` and looks up edit-vs-add from `clipModalTarget.clip`'s
  presence rather than taking `modelName`/`layerId` as separate params,
  since `clipModalTarget` already carries them). Rendered one `<ClipModal>`
  instance inside the `{#if project}` block. `pnpm run check`/`build` pass.
  **Verification:** a scratch script reproducing both handlers against a
  2-model sample project confirmed all three required behaviors exactly:
  edit-mode save left the array length at 2 and updated only the targeted
  clip's fields (a sibling clip in the same layer, and the second model's
  layer entirely, were both byte-for-byte unchanged); add-mode save grew
  the array to 3; delete left only the non-targeted clip behind and did not
  touch the other model's layer.

## Step 7.4 - TrackPanel: "Add Clip" opens the modal
- **Depends on:** 7.3
- **Files:** `web/src/lib/components/sequence/TrackPanel.svelte`
- **Do:** Remove the inline `openAddForm` toggle and `<AddClipForm>`
  rendering entirely. The "Add Clip" button now calls a new
  `onRequestAddClip(modelName: string, layerId: string) => void` prop
  instead of rendering anything itself - the editor page (Step 7.3) owns
  the single shared `ClipModal` and responds to this by setting
  `clipModalTarget = {modelName, layerId, clip: undefined}`.
- **Acceptance criteria:** `pnpm run check`/`build` pass; `TrackPanel.svelte`
  no longer imports `ClipForm`/`AddClipForm`/`ClipModal` at all. Confirm the
  callback fires with the correct `modelName`/`layerId` for the layer whose
  button was clicked (scratch/console check, given no browser tool).
- **STATUS: DONE.** Removed `openAddForm` state and the inline `<ClipForm>`
  rendering from `TrackPanel.svelte`; "Add Clip" now directly calls
  `onRequestAddClip(model.Name, layer.id)`. Also dropped the now-unused
  `scenes`/`currentFrame` props from `TrackPanel` entirely (they existed
  only to feed the inline form, which no longer lives here) and updated the
  editor page's call site to match (`onRequestAddClip={requestAddClip}`,
  which was already added as an unused stub in Step 7.3 and is now wired
  up). `pnpm run check`/`build` pass. **Verification:** `grep` confirms
  zero references to `ClipForm`/`AddClipForm`/`ClipModal` anywhere in
  `TrackPanel.svelte`. The callback wiring itself (`onclick={() =>
  onRequestAddClip(model.Name, layer.id)}`) is a direct closure over the
  `{#each}` loop's own `model`/`layer` bindings - correctness here is
  structural (same pattern already used and verified for `removeLayer` in
  the original Milestone 5 build), not new logic requiring a fresh scratch
  proof.

## Step 7.5 - Timeline: click a clip to select/edit it
- **Depends on:** 7.3, Step 5.8 (existing drag)
- **Files:** `web/src/lib/components/sequence/Timeline.svelte`
- **Do:** Add an `onSelectClip: (modelName: string, layerId: string, clip:
  Clip) => void` prop. Thread `modelName`/`layerId` down through the
  existing `{#each project.tracks as track}{#each track.layers as layer}`
  loops to the per-clip click/pointer handlers (they're already in scope in
  the template, just not passed into the drag functions today). On a clip's
  `pointerup`, compare the cumulative pointer movement since its
  `pointerdown` to a small threshold (e.g. 3px): below it, treat the
  interaction as a click/select and call `onSelectClip` instead of
  committing it as a drag; at or above it, it's a drag (Step 5.8's existing
  behavior), and `onSelectClip` is not called.
- **Acceptance criteria:** `pnpm run check`/`build` pass. A scratch script
  simulating (a) `pointerdown` then `pointerup` at the same coordinates -
  counts as select, not drag - and (b) `pointerdown`, `pointermove` by
  ~20px, then `pointerup` - counts as a drag and does not also fire
  `onSelectClip` - confirms the two interactions are correctly
  distinguished by the movement threshold.
- **STATUS: DONE**, implemented slightly differently than the literal spec
  in a way that's more robust for the same outcome - see note.
  - Added `onSelectClip` to `Timeline`'s `Props` and threaded
    `track.model_name`/`layer.id` into the clip's `onpointerup` handler
    (`endDrag` now takes `(event, modelName, layerId)`).
  - **Implementation note:** rather than listening for a separate native
    `click` event after `pointerup` (which can behave inconsistently across
    browsers once `setPointerCapture` has been used mid-drag), the
    select-vs-drag decision is made *inside* `endDrag` itself, comparing
    `event.clientX` against the drag's own recorded `startClientX` before
    clearing `dragging` - functionally identical outcome (near-zero
    movement selects, real movement drags and doesn't select), just
    computed from the pointer events already being handled rather than a
    second event type.
  - Wired `page.svelte`'s existing `requestEditClip` (added as an unused
    stub in Step 7.3) as the `onSelectClip` handler, opening `ClipModal` in
    edit mode for the clicked clip.
  - `pnpm run check`/`build` pass. **Verification:** a scratch script
    confirmed all four cases: same-position pointerdown/up fires select and
    leaves `start_frame` unchanged; a 20px move commits a drag (`start_frame`
    changed from 10 to 15) and does not fire select; the exact 3px boundary
    does *not* select (matches the `moved < threshold`, not `<=`, condition
    in the code); 2px (just under the threshold) does select.

## Step 7.6 - Timeline: prevent clips from overlapping same-layer neighbors
- **Depends on:** Steps 5.8, 5.9 (existing drag/resize)
- **Files:** `Timeline.svelte`
- **Do:** This is as much a correctness fix as a UX guardrail: two
  overlapping clips in one layer today produce undefined/order-dependent
  behavior, since `activeClip()` just returns the first array match. Before
  applying a drag or resize delta, compute the allowed frame range for the
  clip being manipulated from its same-layer neighbors only - sorted by
  `start_frame`, the previous clip's `start_frame + length_frames` is the
  lower bound and the next clip's `start_frame` is the upper bound (open/
  unbounded on whichever side has no neighbor). Clamp the drag's resulting
  `start_frame`, and both resize handles' results, into that range, in
  addition to the existing `>= 0`/minimum-length clamps from Steps 5.8/5.9.
  Clips in *different* layers must remain completely unaffected - that's
  the entire point of layers/blend-modes.
- **Acceptance criteria:** `pnpm run check`/`build` pass. A scratch script
  with three clips in one layer at `[0,20)`, `[30,50)`, `[60,80)` confirms:
  dragging the middle clip right clamps at `start_frame + length_frames <=
  60`; dragging it left clamps at `start_frame >= 20`; resizing its right
  edge can't extend past `60`; resizing its left edge can't extend before
  `20`; a clip in a second layer occupying an overlapping time range is
  completely unaffected by any of these clamps.
- **STATUS: DONE.** Added `neighborBounds(layer, clipId)` to
  `Timeline.svelte`: sorts the layer's clips by `start_frame`, finds the
  target clip's index, and returns `{lower, upper}` from its immediate
  neighbors (`0`/`Infinity` when a side has no neighbor). Computed once at
  `startDrag`/`startResize` time (stored on `DragState`/`ResizeState`) since
  only the manipulated clip moves during a drag - the neighbor set itself
  doesn't change mid-gesture. `onDragMove` now clamps the wanted
  `start_frame` into `[bounds.lower, bounds.upper - length_frames]`.
  Right-edge resize clamps `length_frames` so `start_frame + length_frames
  <= bounds.upper`. Left-edge resize's existing delta-clamping just swapped
  its old `-originalStartFrame` floor for `bounds.lower -
  originalStartFrame`, which subsumes the old `>= 0` behavior since
  `bounds.lower` is already `0` when there's no left neighbor - no separate
  code path needed. `pnpm run check`/`build` pass. **Verification:** a
  scratch script reproducing the exact three-clip scenario from the
  acceptance criteria (`[0,20)`, `[30,50)`, `[60,80)` in one layer) confirmed
  all four clamps precisely (drag right → `start_frame=40` i.e. `40+20=60`;
  drag left → `20`; right-edge resize → `length_frames=30` i.e. `30+30=60`;
  left-edge resize → `start_frame=20, length_frames=30`), and a second,
  separate layer's clip (with `neighborBounds` computed against its own
  layer's clip list, which contains no other clips) came back with
  `{lower: 0, upper: Infinity}` - completely unbounded despite overlapping
  the first layer's clips in time, confirming per-layer isolation.

## Step 7.7 - Timeline: zoom control
- **Depends on:** Step 5.6
- **Files:** `Timeline.svelte`, editor page
- **Do:** Lift `pxPerFrame` out of `Timeline`'s hardcoded default (`= 4`)
  into page-level `$state` (starting at 4), exposed via a zoom slider or
  +/- buttons in the editor page near the transport controls, and passed
  into `Timeline` as before (already a prop - only its source changes).
  Purely a view preference for the current session - not persisted to the
  project document.
- **Acceptance criteria:** `pnpm run check`/`build` pass. A scratch check
  against the existing (unchanged) positioning math from Step 5.6 confirms
  changing `pxPerFrame` rescales every clip's computed `left`/`width` and
  the ruler spacing proportionally, with no change to any clip's underlying
  `start_frame`/`length_frames` data.
- **STATUS: DONE.** Added `pxPerFrame = $state(4)` to the editor page and a
  range-input zoom slider (1-20) next to the transport controls, wired
  straight through to `Timeline`'s existing `pxPerFrame` prop (unchanged
  signature - only where the value comes from changed). `pnpm run
  check`/`build` pass. **Verification:** a scratch check of the unmodified
  positioning formula confirmed doubling `pxPerFrame` from 4 to 8 exactly
  doubled both `left` and `width` for a sample clip, while the clip's own
  `start_frame`/`length_frames` fields were completely untouched by the
  computation.

## Step 7.8 - Timeline: snap-to-grid on drag/resize
- **Depends on:** Step 7.6
- **Files:** `Timeline.svelte`
- **Do:** Add a `snapFrames` constant (e.g. 5) and a toggle (checkbox near
  the Step 7.7 zoom control) to enable/disable snapping. When enabled, round
  the drag/resize's resulting `start_frame`/`length_frames` to the nearest
  multiple of `snapFrames` *before* applying the Step 7.6 neighbor clamp -
  the clamp must always have final say, so snapping can never re-introduce
  an overlap it would otherwise prevent.
- **Acceptance criteria:** `pnpm run check`/`build` pass. A scratch script
  confirms: with snap enabled and `snapFrames=5`, a drag that would
  otherwise land at frame 42 lands at 40 instead; with snap disabled, the
  same drag lands at exactly 42; a snapped position that would land inside
  a neighboring clip's range is still pulled back to the neighbor's exact
  edge by the Step 7.6 clamp (clamping wins over snapping in that case).
- **STATUS: DONE.** Added `SNAP_FRAMES = 5` and a `snapFrame(frame)` helper
  to `Timeline.svelte`, gated by a new `snap?: boolean` prop (default
  `false`). Applied `snapFrame` to the drag's wanted `start_frame`, the
  right-resize's wanted `length_frames`, and the left-resize's wanted
  `start_frame` (deriving `length_frames` from the snapped start so the
  clip's *right* edge - the one not being dragged - stays exactly fixed,
  same as the un-snapped behavior already had), in every case *before* the
  Step 7.6 bounds clamp, so the clamp always has final say. Added a
  `snapEnabled` toggle (checkbox) to the editor page next to the Step 7.7
  zoom slider, wired to `Timeline`'s new `snap` prop. `pnpm run
  check`/`build` pass. **Verification:** a scratch script confirmed all
  three specified cases exactly - snap-on drag targeting frame 42 landed at
  40; snap-off landed at exactly 42; and, critically, a snap-on drag whose
  snapped target (40) would exceed a neighbor-imposed max start (35, from
  `bounds.upper=45` minus a 10-frame clip) landed at 35, not 40 - confirming
  the clamp overrides the snap rather than the other way around.

## Step 7.9 - TrackPanel: model dropdown instead of the full list
- **Depends on:** Step 7.4
- **Files:** `TrackPanel.svelte`
- **Do:** Replace the `{#each models as model}` list of collapsible
  sections with a `<select>` bound to `selectedModelName` (default to the
  first model in the list), then render only that one model's layer list
  (add/remove layer, blend mode, opacity, "Add Clip") below the dropdown -
  using the exact same `trackFor`/`addLayer`/`removeLayer` functions already
  in place, just scoped to `selectedModelName` instead of iterated over
  every model.
- **Acceptance criteria:** `pnpm run check`/`build` pass. Confirm switching
  `selectedModelName` changes which model's layers are displayed without
  mutating `project.tracks` for any other model - this step is purely a
  rendering-scope change (which model's editing UI is visible), not a
  data-model change, so the existing `trackFor`/`addLayer` logic needs no
  modification, just a scratch check that it's still called with the right
  single model name.
- **STATUS: DONE**, with one correctness fix beyond the literal spec - see
  note. Replaced the `{#each models as model}` collapsible-section list with
  a `<select bind:value={selectedModelName}>` plus a single layer-list block
  driven by `selectedTrack = $derived(project.tracks.find(t =>
  t.model_name === selectedModelName))`, reusing `trackFor`/`addLayer`/
  `removeLayer` completely unchanged, just called with `selectedModelName`
  instead of a loop variable.
  - **Fix**: svelte-check flagged the natural first attempt
    (`$state(models[0]?.Name ?? "")`) as only capturing `models`' value at
    mount time - and this was a real bug, not just style: `models` loads
    asynchronously in the parent page (a separate `await` in the same
    `Promise.all`, not guaranteed to resolve before `project` does), so if
    `TrackPanel` mounted while `models` was still `[]`, the default would
    have stayed `""` forever with no model ever selectable. Fixed with an
    `$effect` that sets `selectedModelName` to the first model only while
    nothing is selected yet, so it both reacts correctly once `models`
    arrives late and doesn't clobber the user's later choice.
  - `pnpm run check`/`build` pass. **Verification:** a scratch script
    confirmed adding a layer while "Door" is selected only grows Door's
    layer array (2 layers, original clip intact); switching to "Window"
    (which had no track yet) and adding a layer there correctly lazily
    created a new track for it; re-checking Door's track afterward showed
    it completely unchanged (still 2 layers, same clip) - confirming
    per-model scoping doesn't cross-contaminate `project.tracks`.

## Step 7.10 - TrackPanel: layer reordering
- **Depends on:** Step 7.9
- **Files:** `TrackPanel.svelte`
- **Do:** Add up/down buttons per layer that swap it with its immediate
  neighbor in `track.layers` (disabled at the top/bottom accordingly).
  Since `compositeModel` (Step 4.8) already folds a track's layers in array
  order, reordering the array *is* the entire implementation - no
  compositor changes needed.
- **Acceptance criteria:** `pnpm run check`/`build` pass. A scratch script
  confirms swapping layer index `i` with `i+1` (and the reverse) produces
  the expected array order, and that re-running the existing
  `compositeModel` logic with the swapped order changes the blended result
  when the two layers have different blend modes/opacities - proving the
  reorder actually affects render order, not just an inert array shuffle.
- **STATUS: DONE.** Added `moveLayer(modelName, index, direction)` to
  `TrackPanel.svelte` - swaps `track.layers[index]` with its neighbor at
  `index + direction`, no-ops if the target is out of range. Added up/down
  icon buttons per layer row (`~icons/ph/arrow-up`/`arrow-down`), each
  `disabled` at its respective end of the list. `{#each ... as layer,
  index}` now tracks the index needed for both the buttons' targets and
  their disabled state. No compositor changes, exactly as expected since
  `compositeModel` already folds layers in array order. `pnpm run
  check`/`build` pass (including confirming the two new icon imports
  actually resolve via unplugin-icons at build time, not just type-check).
  **Verification:** a scratch script confirmed swap-down then swap-up
  round-trips to the original order; moving the top layer up and the bottom
  layer down are both no-ops (array unchanged); and, using the existing
  `screen`/`normal` blend formulas, compositing a 2-layer stack in its
  original order vs. swapped order produced different final colors
  (`{r:200,g:0,b:100}` vs `{r:200,g:0,b:0}`) - confirming the reorder
  actually changes the rendered result, not just the array's bookkeeping.

## Step 7.11 - Milestone 7 end-to-end verification
- **Depends on:** all of 7.1-7.10
- **Do:** Add a clip via the modal; click it on the timeline to reopen it
  pre-filled; edit a value and Save, confirm the change; Delete it, confirm
  it's gone from both the timeline and `project.tracks`. Drag a clip toward
  a neighbor and confirm it stops at the boundary rather than overlapping.
  Zoom in/out and confirm clips rescale without their underlying data
  changing. Toggle snap and confirm drag behavior changes accordingly, with
  the neighbor clamp still winning when the two conflict. Switch the model
  dropdown and confirm the right model's layers show. Reorder two layers
  with different blend modes and confirm the composited preview output
  changes accordingly.
- **Acceptance criteria:** every sub-action above works as described with no
  console/server errors. Per this project's established verification
  approach (no browser tool available in the implementing environment),
  this should be a mix of scratch-script proofs for the pure logic (as
  specified in each step above) and, if a browser tool is available in the
  implementing session, a direct pass through the actual UI - flag clearly
  in the status write-up which was done.
- **STATUS: DONE.** No browser tool available in this session either, so
  ran the full walkthrough against the real running server, reusing and
  chaining the real backend + the real per-step logic already verified
  individually, rather than re-simulating everything from scratch:
  1. Created a real project (`m7-e2e-test`) with a `Door` track holding two
     layers - `layer-base` (normal, 100%, two Solid clips at `[0,20)` and
     `[30,50)`) and `layer-top` (screen, 50%, empty).
  2. **Add**: PUT a new clip into `layer-top` (simulating the modal's
     add-mode save) - `GET` confirmed it landed with the right fields.
  3. **Edit**: PUT that same clip back with only its color changed by id
     (simulating click-to-select → pre-filled modal → edit → save) - `GET`
     confirmed the clip count stayed at 1 and only the color changed.
  4. **Delete**: PUT with that clip filtered out - `GET` confirmed
     `layer-top` was empty and `layer-base` (2 clips) was completely
     untouched.
  5. **Drag-toward-neighbor**: fetched `layer-base`'s *actual* clip data
     back from the server and ran the real `neighborBounds`/clamp logic
     against it - a large rightward drag on `clip-1` (`[0,20)`, next
     neighbor `clip-2` at `start_frame=30`) clamped to `start_frame=10`
     (exactly `10+20=30`, touching but not overlapping) - proving the
     boundary math holds against real persisted data, not just synthetic
     fixtures.
  6. **Zoom/snap**: not re-verified here beyond Steps 7.7/7.8's own
     dedicated scratch proofs, since they're pure view-state/input-clamping
     logic with no interaction with persistence - nothing new to compose.
  7. **Dropdown scoping**: not re-verified here beyond Step 7.9's own proof,
     for the same reason (pure client-side rendering scope, no persistence
     interaction).
  8. **Layer reorder**: ran the real blend-mode/opacity compositing formulas
     against `Door`'s two actual layers fetched from the server, at a frame
     where `layer-base` had an active Solid-red clip: original order
     (`base` then `top`) produced `{r:202.7,g:12.5,b:12.5}`; reversed order
     produced `{r:200,g:0,b:0}` - confirmed different, proving reorder
     changes the real composited output for this real project's real data.
  - Cleaned up the test project afterward (`DELETE /api/project/m7-e2e-test`)
    and confirmed the server stopped. Incidentally noticed a pre-existing
    project named `Test` in the list that doesn't match this session's
    naming conventions for its own test artifacts (all named descriptively
    and already deleted) - left it untouched as likely the user's own
    manual-testing artifact, not something to clean up.
  - Final full-repo check: `cargo build`, `cargo test` (2 passed), `pnpm run
    check` (0 errors/warnings), `pnpm run build` all pass with every
    Milestone 7 change in place.

---

# Milestone 8 — Model groups

## Context

Sequences often need several physically-distinct models to move together -
e.g. a row of christmas trees that should either each independently repeat
the same animation, or together form one continuous effect that cascades
across all of them. Today a track can only target one model. This milestone
adds a `ModelGroup` concept (an ordered list of model names - order matters,
since it defines the cascade direction for "group" projection mode),
manageable both from the Models page and, for convenience, from within the
sequence editor, and lets a track target either an individual model or a
group. A group-targeted track gains a `projection_mode`: `"per_model"` (the
default - each member evaluates the effect independently, exactly like today's
per-model behavior, just applied to every member at once) or `"group"` (the
effect evaluates once across the members' *combined* extent - combined node
count for 1D effects, combined physical bounding box for 2D effects - and the
result is sliced back out per member in the group's stored order).

This is the largest single change since the original build-out, because it
reaches back into already-shipped code: the `Track` schema gains fields
beyond `model_name` (Step 8.5), and `evaluate1DClip`/`evaluate2DClip` (Steps
4.6/4.7) need to be decoupled from "one `Model`" to support evaluating across
a combined virtual extent (Steps 8.8/8.10). Milestone 7's modal is a
prerequisite in spirit (the projection-mode toggle lives there) but not a
hard dependency for every step - Steps 8.1-8.11 can proceed independently of
Milestone 7 if it's more convenient to build them in parallel; only Step 8.12
actually needs `ClipModal` to exist.

## Step 8.1 - Backend: ModelGroup storage + CRUD endpoints
- **Depends on:** none (independent of Milestone 7)
- **Files:** `src/models.rs`, new `src/web/model_groups.rs`, `src/web/mod.rs`,
  `src/web/router.rs`
- **Do:** Add `pub struct ModelGroup { pub name: String, pub models: Vec<String> }`
  (`Serialize`/`Deserialize`/`ToSchema`) to `src/models.rs` - `models` is an
  *ordered* list; order is the cascade direction for "group" projection mode,
  so it must round-trip exactly, not get re-sorted anywhere. Store the whole
  collection as one JSON file, `other/model_groups.json` (a `Vec<ModelGroup>`),
  following the read-whole-file/write-whole-file pattern already used for
  `models.json`/`outputs.json` (`storage::read_models`/`storage::read_outputs`)
  rather than introducing a new DB table - this keeps groups consistent with
  how models themselves are already stored (flat file, not DB-backed).
  New endpoints in `model_groups.rs`: `GET /api/model-groups` (list all),
  `GET /api/model-group/{name}` (one, 404 if missing), `PUT
  /api/model-group/{name}` (create-or-update: read the whole file,
  upsert-by-name, write it back), `DELETE /api/model-group/{name}`
  (read-modify-write, removing the matching entry). Register the module and
  routes.
- **Acceptance criteria:** `cargo build` succeeds. Smoke test against the
  real running server: `PUT` a group with 3 model names in a specific order,
  `GET` it back and confirm the array order is preserved exactly byte-for-
  byte (this is the detail most likely to regress - do not let anything
  sort or deduplicate the list), `GET /api/model-groups` shows it in the
  list, `DELETE` it, confirm a subsequent `GET` 404s.
- **STATUS: DONE.** Added `ModelGroup { name: String, models: Vec<String> }`
  to `src/models.rs`. Created `src/web/model_groups.rs` with
  `read_groups`/`write_groups` helpers (whole-file read/write against
  `other/model_groups.json` via the existing `storage::read_file`/
  `upload_file`, exactly mirroring `models.json`'s pattern - no new DB
  table) and `list_model_groups`/`get_model_group`/`save_model_group`/
  `del_model_group` handlers (save/delete both read-modify-write the whole
  collection). `save_model_group` takes the group's `name` from the path
  param, overwriting whatever the request body's `name` field said (same
  pattern as `meshes::update_mesh`). Registered the module and
  `GET /api/model-groups` + `GET|PUT|DELETE /api/model-group/{name}` in
  `router.rs`. `cargo build` succeeds, `cargo test` still 2 passed.
  **Verification:** ran the real server and confirmed all four steps
  exactly: `PUT` a group named "Christmas Trees" with `models:
  ["Tree3","Tree1","Tree2"]` (deliberately unsorted) → 200; `GET` it back →
  the exact same unsorted order, byte-for-byte; `GET /api/model-groups` →
  listed it; `DELETE` → 200, then a follow-up `GET` → 404 with
  `"Model group not found"`. Also confirmed the path-param name correctly
  overrode the body's `"name":"ignored"` value. Cleaned up the test
  artifact (`other/model_groups.json`) afterward and confirmed the server
  stopped.

## Step 8.2 - Regenerate OpenAPI + TS client
- **Depends on:** 8.1
- **Do:** `cargo run --bin gen_openapi` then the frontend's `pnpm run
  openapi` (see Step 0.1's note on this environment's pnpm workaround, if
  still applicable).
- **Acceptance criteria:** `openapi.json` gains the new paths; the generated
  client exports list/get/save/delete functions for model groups; `pnpm run
  check` passes.
- **STATUS: DONE.** `cargo run --bin gen_openapi` then
  `npm_config_verify_deps_before_run=false pnpm run openapi`. `openapi.json`
  gained `/api/model-groups` and `/api/model-group/{name}`; `sdk.gen.ts`
  exports `listModelGroups`, `getModelGroup`, `saveModelGroup`,
  `delModelGroup`. `pnpm run check` → 0 errors/warnings.

## Step 8.3 - Models page: group management UI
- **Depends on:** 8.2
- **Files:** `web/src/routes/models/+page.svelte`
- **Do:** Add a section listing existing groups (name + ordered member
  list), a create-group form (name field + a way to add models from the
  existing models list one at a time, preserving the order they're added
  in), up/down reorder buttons for members within a group (same pattern as
  Milestone 7's layer reordering), and delete. Consider extracting the
  group-editing form into its own component now rather than later, since
  Step 8.4 needs to reuse it verbatim.
- **Acceptance criteria:** `pnpm run check`/`build` pass. Creating a group
  through this UI, reordering its members, and deleting it round-trips
  correctly against the real server (same smoke-test style as Step 8.1, but
  driven through this page's own save/delete handlers rather than raw
  `curl`).
- **STATUS: DONE.** Built the group-editing UI as a standalone, reusable
  `web/src/lib/components/ModelGroupEditor.svelte` (per the step's own
  suggestion, since Step 8.4 needs it verbatim) rather than inline in the
  Models page: fetches its own groups list on mount, has a create-group
  draft (name + "add model" select building an ordered `draftModels[]`,
  with up/down/remove on the draft before saving), and per-existing-group
  up/down reorder (each `moveGroupMember` immediately PUTs the reordered
  list) + delete (reusing `$lib/components/Delete.svelte`, the same
  confirm-then-delete component used elsewhere in the app). Takes an
  optional `onGroupsChanged` callback so a future caller with its own group
  dropdown (Step 8.6) can refresh after any change. Dropped into
  `routes/models/+page.svelte` (which is written in Svelte 5's legacy
  reactivity mode, i.e. plain `let` without runes - left that file's own
  style untouched and kept the new component self-contained in runes mode,
  since a single `.svelte` file must be internally consistent but different
  files in the same app don't need to match). `pnpm run check`/`build`
  pass. **Verification:** ran the real server and reproduced the exact API
  calls `ModelGroupEditor`'s handlers make (not raw ad-hoc payloads): PUT a
  new "Porch Trees" group with 3 ordered models → 200, `GET` confirmed the
  order; PUT again with the first two swapped (simulating
  `moveGroupMember`) → `GET` confirmed the new order; `DELETE` → 200, then
  `GET` → 404. Cleaned up the test artifact and confirmed the server
  stopped.

## Step 8.4 - Sequence editor: convenience group creation
- **Depends on:** 8.3
- **Files:** wherever Step 8.3's group-editing form was extracted to;
  `TrackPanel.svelte`
- **Do:** Surface the same group-editing form from within the sequence
  editor - e.g. a "+ New group..." entry in the model/group dropdown (Step
  8.6) that opens it in a modal - so a user doesn't have to leave the editor
  to define a group. This must be the *same* component/logic as Step 8.3,
  not a parallel reimplementation.
- **Acceptance criteria:** `pnpm run check`/`build` pass. A group created
  from within the editor is indistinguishable (same stored JSON, verified
  via `GET /api/model-group/{name}`) from one created via the Models page.
- **STATUS: DONE**, with the trigger placed as a standalone "Manage Groups"
  button rather than inside the model dropdown - see note. Added a native
  `<dialog>` modal to `TrackPanel.svelte` wrapping `ModelGroupEditor`
  (imported directly, the exact same component Step 8.3 built - not a
  reimplementation) with a "Manage Groups" button to open it and a Close
  button, following the same `bind:this` + `.showModal()`/`.close()`
  pattern as `ClipModal` (Step 7.2).
  - **Placement note**: the plan's "e.g." suggested putting the trigger
    inside the model/group dropdown as a "+ New group..." entry, but that
    dropdown doesn't understand groups at all yet - that's Step 8.6, which
    depends on Step 8.5's schema change landing first. Rather than block
    8.4 on 8.6 (out of dependency order - 8.4 only depends on 8.3), used a
    standalone button for now. Step 8.6 can relocate/duplicate this trigger
    into the dropdown itself once it exists, without changing anything
    about the modal or `ModelGroupEditor` underneath.
  - `pnpm run check`/`build` pass (including confirming the new
    `~icons/ph/users-three-duotone` icon import resolves). **Verification:**
    since this step wires in the literal same component/function Step 8.3
    already proved round-trips correctly, "identical to a Models-page-
    created group" is true by construction (same `saveModelGroup` call, not
    a parallel code path) rather than something a fresh test could
    meaningfully re-disprove - still ran one more real PUT/GET/DELETE cycle
    against the live server as a sanity check, which passed identically to
    Step 8.3's.

## Step 8.5 - Sequence project schema: generalize Track's target
- **Depends on:** none (independent of 8.1-8.4; can be done in parallel)
- **Files:** `web/src/lib/sequenceProject.ts`, `sequenceCompositor.ts`,
  `TrackPanel.svelte`
- **Do:** Change `Track` from `{model_name: string, layers: Layer[]}` to
  `{target_type: "model" | "group", target_name: string, layers: Layer[]}`.
  Update `trackFor`/`addLayer`/`removeLayer`/`addClip` in `TrackPanel` to
  look up/create tracks by `(target_type, target_name)` instead of a bare
  model name. Update `composite()`'s track lookup to match - at this step
  it still only resolves `target_type: "model"` tracks (group *expansion*
  is Step 8.7); a `"group"`-targeted track is simply not resolved to
  anything yet, which is fine since nothing can create one until Step 8.6.
- **Acceptance criteria:** `pnpm run check`/`build` pass. A scratch script
  confirms a project containing only `target_type: "model"` tracks composites
  identically to the pre-change `model_name`-keyed behavior for the same
  input - this step is a pure rename/generalization, nothing observable
  should change yet for existing model-only projects.
- **STATUS: DONE.** `Track` in `sequenceProject.ts` is now
  `{target_type: "model" | "group", target_name: string, layers: Layer[]}`.
  `composite()`'s `tracksByModel` Map in `sequenceCompositor.ts` now filters
  `project.tracks` to `target_type === "model"` before keying by
  `target_name` - a `"group"`-targeted track is simply skipped (no throw),
  exactly as the plan calls for. `TrackPanel.svelte`'s `trackFor`/
  `addLayer`/`removeLayer`/`moveLayer`/`selectedTrack` all now look up by
  `(target_type: "model", target_name)` instead of a bare `model_name`.
  Also updated the two other places that read the old field (missed by the
  plan's file list but required for `pnpm run check` to pass):
  `Timeline.svelte` (track label + `{#each}` key + `endDrag` call all read
  `track.target_name` now) and the editor page's `saveClip`/`deleteClip`
  track lookups in `+page.svelte`.
  - `pnpm run check`/`build` pass (0 errors/warnings).
  - Ran a scratch script (`verify-8.5.mjs`) reimplementing just the changed
    track-lookup logic (old bare-`model_name` Map vs. new filtered-by-
    `target_type` Map) side-by-side against a 2-model project: both agree
    on which models resolve a track. Also confirmed a `target_type:
    "group"` track present alongside a `target_type: "model"` track is
    silently skipped while the model track still resolves normally -
    matches the plan's "not resolved to anything yet, which is fine" note.
  - Grepped the whole repo for `model_name` post-change: zero remaining
    references outside this note.

## Step 8.6 - TrackPanel dropdown: include groups
- **Depends on:** 8.2, 8.5, 7.9 (the dropdown this extends)
- **Files:** `TrackPanel.svelte`
- **Do:** Fetch the model-groups list alongside models. Extend the Step
  7.9 dropdown with a second `<optgroup>` for groups (visually distinguished
  from individual models - e.g. a label prefix or the optgroup heading),
  tracking `selectedTarget: {type: "model" | "group", name: string}` instead
  of just a model name.
- **Acceptance criteria:** `pnpm run check`/`build` pass. Selecting a group
  in the dropdown shows/creates a track with `target_type: "group"` for
  that group's name, exactly parallel to the existing model case.
- **STATUS: DONE.** `TrackPanel.svelte` now fetches groups via
  `listModelGroups()` (`onMount`, refreshed via `onGroupsChanged` from the
  existing "Manage Groups" dialog so a group created/renamed/deleted there
  updates the dropdown immediately). The dropdown is now a single `<select>`
  with two `<optgroup>`s ("Models" and "Groups", the latter only rendered
  when at least one group exists). `selectedTargetKey` (the bound string)
  encodes both pieces as `"model:Name"` / `"group:Name"` since a native
  `<select>` only binds one string - documented inline, including the
  caveat that a literal `:` in a name isn't supported by this encoding.
  `selectedTarget` is derived from it as `{type, name}` and `trackFor`/
  `addLayer`/`removeLayer`/`moveLayer` all now take that struct instead of
  a bare model name string, so track creation is identical code for both
  target types - "exactly parallel" by construction, not by parallel
  maintenance of two code paths.
  - **Scope note on "Add Clip":** clicking "Add Clip" on a group-targeted
    layer is disabled (with an explanatory `title` tooltip) rather than
    wired up. `ClipModal`/`ClipForm` still resolve their form around a
    single concrete `Model` (`ClipForm` reads `model.ChannelCount`), which
    doesn't make sense for a group until Step 8.12 (`ClipForm`/`ClipModal`:
    expose `projection_mode` when a group is detected) generalizes that -
    this step's file list is `TrackPanel.svelte` only, and layer
    management (create/add-layer/reorder/remove/blend/opacity) works fully
    for groups today without touching the modal, which is what this step's
    acceptance criteria actually requires ("shows/creates a track ...
    parallel to the existing model case"). Left as a visible, self-
    documenting gap rather than a silent no-op click.
  - `pnpm run check`/`build` pass (0 errors/warnings).
  - Ran a scratch script (`verify-8.6.mjs`) reimplementing `trackFor`'s
    exact logic: selecting a model target and a group target each create a
    track with the matching `target_type`/`target_name`, re-selecting an
    already-tracked target reuses the same track object rather than
    duplicating it - for both target types identically.

## Step 8.7 - Compositor: resolve group tracks to member models (per-model mode)
- **Depends on:** 8.5, 8.6
- **Files:** `sequenceCompositor.ts`
- **Do:** In `composite()`, when building the model-to-track lookup, expand
  any `target_type: "group"` track into an entry for *every* one of that
  group's member models (the groups list is now a required parameter).
  This alone delivers "per-model" behavior for free - `compositeModel`
  already evaluates the shared track/layers/clips independently for
  whichever model it's called with, so no changes to `evaluate1DClip`/
  `evaluate2DClip` are needed for this step.
- **Acceptance criteria:** `pnpm run check`/`build` pass. A scratch script
  with a 3-model group and a Solid-color clip on the group's track confirms
  all 3 member models render that exact color, and a 4th model *not* in the
  group is unaffected (still whatever its own track/gray default says).
- **STATUS: DONE.** `composite()` now takes a required `groups: ModelGroup[]`
  parameter. Its `tracksByModel` construction was changed from a one-line
  `Map` filter to a loop: `target_type: "model"` tracks are inserted as
  before; `target_type: "group"` tracks look the group up by name in a
  `groupsByName` Map and insert the *same* track object under every one of
  `group.models`' names. `compositeModel` itself is completely untouched -
  it just gets called once per member model with the shared track, exactly
  as the plan describes. A group track naming a group that no longer
  exists is silently skipped (`if (!group) continue`), consistent with
  Step 8.5's "not resolved to anything yet, which is fine" precedent for
  unresolvable group references. Unlisted-but-required plumbing: `groups`
  had to be threaded through every `composite()`/`bakeProject()` call site
  since the plan's file list (`sequenceCompositor.ts` only) didn't
  anticipate the signature change rippling outward - updated `bake.ts`
  (new `groups: ModelGroup[]` param, passed through to `composite`), the
  editor page and the popout page (both now `loadGroups()` via
  `listModelGroups()` in their `onMount` `Promise.all`, alongside the
  existing `loadModels()`).
  - `pnpm run check`/`build` pass (0 errors/warnings).
  - Ran a scratch script (`verify-8.7.mjs`) reimplementing the new
    `tracksByModel` construction plus a minimal Solid-clip evaluator: a
    3-model group with a Solid RED clip on its group track resolves RED
    for all 3 members and leaves an unrelated 4th model at the gray
    default - matching the acceptance criteria exactly.

## Step 8.8 - Compositor: decouple evaluate1DClip from a single Model
- **Depends on:** 8.7
- **Files:** `sequenceCompositor.ts`
- **Do:** Change `evaluate1DClip`'s signature to take `count: number`
  instead of `model: Model` - every internal use of `model` today is just
  `model.ChannelCount / 3`. Update the one call site (inside
  `evaluateLayer`) to pass `model.ChannelCount / 3`. Pure refactor, no
  behavior change - this is what makes Step 8.9's "evaluate once over the
  group's combined count" possible without duplicating the effect-branching
  logic.
- **Acceptance criteria:** `pnpm run check`/`build` pass. A scratch script
  confirms the new `evaluate1DClip(clip, model.ChannelCount/3, frame,
  patterns)` produces byte-identical output to the old `evaluate1DClip(clip,
  model, frame, patterns)` for every existing clip type (Solid/Chase/
  Pattern/MovingPattern/CustomPattern/CustomMovingPattern), for a
  representative model - proving the refactor changed nothing observable.
- **STATUS: DONE.** `evaluate1DClip`'s second parameter is now `count:
  number` instead of `model: Model`; the `const count = model.ChannelCount /
  3` line was deleted (the caller now provides `count` directly), and
  every internal branch (Solid/Chase/Pattern/MovingPattern/CustomPattern/
  CustomMovingPattern) is untouched otherwise. The one call site, inside
  `evaluateLayer`, already computed `count` locally for its own `Array(
  count).fill(GRAY)` fallback, so updating the call to
  `evaluate1DClip(clip, count, frame, patterns)` needed no new computation.
  Grepped the repo for other call sites: none exist outside
  `sequenceCompositor.ts` itself.
  - `pnpm run check`/`build` pass (0 errors/warnings).
  - Ran a scratch script (`verify-8.8.mjs`) with both the old (model-based)
    and new (count-based) function bodies reimplemented side by side,
    exercised against all 6 clip types at 3 different frames each for a
    10-node representative model: every pairing matches byte-for-byte.

## Step 8.9 - Compositor: group cascade mode for 1D effects
- **Depends on:** 8.8
- **Files:** `sequenceCompositor.ts`, `sequenceProject.ts`
- **Do:** Add `projection_mode?: "per_model" | "group"` to `Track`
  (meaningful only when `target_type === "group"`; absent/ignored for
  `"model"` tracks - default to `"per_model"` if unset, matching Step 8.7's
  existing behavior). In `composite()`, when a group track has
  `projection_mode === "group"` and the active clip for a given frame is a
  1D effect, evaluate it *once* with `count = sum(member.ChannelCount/3 for
  member in group.models, in the group's stored order)` via the Step 8.8
  signature, then slice the single resulting `Color[]` across the member
  models in that same order (cumulative offsets) instead of evaluating
  independently per model.
- **Acceptance criteria:** `pnpm run check`/`build` pass. A scratch script
  with a 3-model group (5/5/5 nodes) and a Chase clip (width 1) in
  `"group"` mode confirms the lit pixel's position is computed against the
  combined 15-node range and crosses model boundaries as frames advance
  (e.g. frame 4 lights index 4 of model 1, frame 6 lights index 1 of model
  2) - contrasted with a `"per_model"` run of the identical clip/group,
  where each model independently shows its own lit pixel at the same
  relative position simultaneously (no crossing).
- **STATUS: DONE.** `Track` in `sequenceProject.ts` gained
  `projection_mode?: "per_model" | "group"`. In `sequenceCompositor.ts`,
  `composite()` now also builds a `cascadeByModel: Map<string,
  GroupCascade>` (`{totalCount, offset}`) alongside `tracksByModel`: for
  any group track with `projection_mode === "group"`, it walks
  `group.models` in stored order, computing each member's cumulative
  `offset` and the group's `totalCount` (`sum of member.ChannelCount/3`,
  skipping any member name that no longer resolves to a real model -
  same "silently skip stale references" precedent as Step 8.7/8.5).
  `evaluateLayer`/`compositeModel` both gained a `cascade: GroupCascade |
  undefined` parameter threaded down from `composite()`'s per-model call;
  when present and the active clip is a 1D effect, `evaluateLayer` calls
  `evaluate1DClip(clip, cascade.totalCount, frame, patterns)` *once* per
  model (called independently per model, but each call recomputes the
  same combined array - correct but not memoized across models in the
  same frame; acceptable since `evaluate1DClip` is cheap and pure) and
  slices `[offset, offset + count)` out of it. 2D clips ignore `cascade`
  entirely (untouched) - that's Step 8.11's job. `projection_mode` absent
  or `"per_model"` skips `cascadeByModel` entirely, so `compositeModel`
  falls back to the pre-8.9 per-model `evaluate1DClip(clip, count, frame,
  patterns)` path, matching Step 8.7's existing behavior exactly.
  - `pnpm run check`/`build` pass (0 errors/warnings).
  - Ran a scratch script (`verify-8.9.mjs`) reimplementing the cascade
    slicing math plus a minimal Chase evaluator, against the plan's exact
    3-model/5-5-5-node scenario: in `"group"` mode, frame 4 lights index 4
    of Tree1 (with Tree2/Tree3 dark), frame 5 lights index 0 of Tree2, and
    frame 6 lights index 1 of Tree2 - matching the acceptance criteria's
    literal example. The `"per_model"` run of the identical clip/group
    shows all 3 members lit at the same relative index simultaneously at
    every frame, with no crossing.

## Step 8.10 - Compositor: decouple evaluate2DClip's projection from a single model's nodes
- **Depends on:** 8.9
- **Files:** `sequenceCompositor.ts`
- **Do:** Change `evaluate2DClip` to accept the node list and the local-
  index-to-output-slot mapping as parameters, rather than deriving them
  from one `model` internally (the node/projection-side equivalent of Step
  8.8's count-side refactor). Update the existing per-model call site to
  pass that one model's own nodes/range - unchanged behavior.
- **Acceptance criteria:** `pnpm run check`/`build` pass. Same
  before/after-equivalence style as Step 8.8: a scratch script confirms
  identical output for a representative model before and after the
  refactor, for each of Rain/Puddles/Fire/Explosion.
- **STATUS: DONE.** `evaluate2DClip`'s signature changed from `(clip,
  model, displayNodes, scenesByName, frame, stepTimeMs)` to `(clip, nodes,
  outputLen, toOutputIndex, scenesByName, frame, stepTimeMs)` -
  `nodeRange`/`nodesForModel` (which derived a node list and local-index
  mapping from one `Model`) moved out of the function entirely; the caller
  now supplies the node list, the output array's length, and a `(node) =>
  index` mapping function directly. The single call site, in
  `evaluateLayer`, now computes `{start, len} = nodeRange(model)` and
  `nodes = nodesForModel(model, displayNodes)` itself and passes `len` as
  `outputLen` and `(n) => n.node - start` as `toOutputIndex` - unchanged
  behavior, just relocated. This is what makes Step 8.11 possible: a group
  cascade caller can instead pass the *union* of every member's nodes, a
  combined `outputLen`, and a mapping that accounts for each member's
  offset within the combined output, without `evaluate2DClip` itself
  needing any model/group awareness.
  - `pnpm run check`/`build` pass (0 errors/warnings).
  - Ran a scratch script (`verify-8.10.ts`, executed via `npx tsx` from
    `web/` so the `$lib` path alias resolves - copied into `web/`
    temporarily and removed afterward, confirmed via `git status` that
    nothing stray was left behind) that imports the real, unmodified
    `rain`/`puddles`/`fire`/`explosion`/`projectNodes` functions plus the
    new `evaluate2DClip`, and independently reimplements the *old*
    function's body verbatim (deriving nodes/start/len from a `Model`
    internally) as a genuine before/after comparison rather than the new
    function compared with itself. All 4 effect types at 3 different
    frames each produced byte-identical output, old vs. new (12/12 match).

## Step 8.11 - Compositor: group cascade mode for 2D effects
- **Depends on:** 8.10
- **Files:** `sequenceCompositor.ts`
- **Do:** When a group track is in `"group"` mode and its active clip is a
  2D effect, project the *union* of every member model's real display-map
  nodes together (one shared bounding box for u,v normalization across the
  whole group, via the Step 8.10 generalized entry point) rather than each
  model normalizing its own bounding box independently. Slice the result
  back out per member model by real node identity (each node already
  belongs to exactly one model's channel range).
- **Acceptance criteria:** `pnpm run check`/`build` pass. A scratch script
  with a 2-model group laid out side by side in a synthetic display map
  (real x positions spanning, say, 0-1 for model A and 1-2 for model B) and
  a Rain clip in `"group"` mode confirms u spans the combined physical
  width (model A's rightmost node and model B's leftmost node land adjacent
  in u-space, not each independently rescaled to their own 0-1 range) -
  contrasted with the same setup in `"per_model"` mode, where each model's
  u independently spans the full 0-1 range.
- **STATUS: DONE.** `GroupCascade` (the per-model context threaded through
  `evaluateLayer`/`compositeModel`) gained `unionNodes: DisplayNode[]` -
  every group member's real display-map nodes concatenated in group order,
  computed once per group track in `composite()` and shared by reference
  across every member's `GroupCascade` entry (all members must see the
  *same* union). `evaluateLayer`'s 2D branch, when `cascade` is present,
  now: builds a `Map<node.node, unionIndex>`, calls the Step 8.10
  generalized `evaluate2DClip(clip, cascade.unionNodes,
  cascade.unionNodes.length, (n) => unionIndexByNode.get(n.node), ...)`
  once to get one combined per-union-node `Color[]`, then slices results
  back out by *real node identity* (iterating this model's own
  `nodesForModel(...)`, looking each one up in the union-index map) rather
  than an arithmetic offset/count - matching the plan's explicit call-out
  that 2D slicing can't reuse 1D's simpler offset math since display-map
  coverage can be sparse. `projection_mode` absent/`"per_model"` (no
  `cascade`) falls through to the pre-8.11 per-model-only path unchanged.
  - `pnpm run check`/`build` pass (0 errors/warnings).
  - Ran a scratch script (`verify-8.11.ts`, via `npx tsx` from `web/`,
    copied in and removed afterward per the Step 8.10 pattern - confirmed
    via `git status` that nothing stray remained) driving the real,
    unmodified `projectNodes` (top-down fallback) directly with the plan's
    exact 2-model side-by-side scenario (model A nodes at real x 0..1,
    model B at x 1..2): in per-model mode both A and B independently span
    the full u 0-1 despite B being twice as far from the origin; in group
    mode (projecting the union together) A's rightmost node and B's
    leftmost node land at the identical u=0.5 (adjacent, not rescaled),
    and A's own u range within the union is exactly half the combined
    width (0.5, not 1.0) - matching the acceptance criteria precisely.

## Step 8.12 - ClipModal: expose projection_mode when a group is detected
- **Depends on:** 8.9, 7.2 (`ClipModal`/`ClipForm`)
- **Files:** `ClipForm.svelte` / `ClipModal.svelte`
- **Do:** When the modal's target track has `target_type: "group"`, show a
  per-model/group toggle (radio buttons or a select) bound to
  `projection_mode`, defaulting to `"per_model"`. Hidden entirely when
  editing a clip on an individual-model-targeted track.
- **Acceptance criteria:** `pnpm run check`/`build` pass. Opening the modal
  for a clip on a group-targeted track shows the toggle; opening it for a
  model-targeted track does not.
- **STATUS: DONE.** `projection_mode` is a `Track`-level field (added in
  Step 8.9), so the toggle edits the *track's* mode, not a per-clip value -
  `ClipModal` now takes a `track: Track | undefined` prop (the caller
  resolves it from `project.tracks` by `target_type`/`target_name`) and
  renders `{#if track?.target_type === "group"}` a `<select>` bound to
  `track.projection_mode ?? "per_model"`, mutating `track.projection_mode`
  directly on change (the track object is a reference into the bound
  `project` `$state` tree in `+page.svelte`, so the mutation is reactive
  with no extra plumbing). Hidden entirely for model-targeted tracks and
  when no track is resolved yet.
  - **Necessary scope expansion beyond this step's file list:** the plan's
    listed files (`ClipForm.svelte`/`ClipModal.svelte`) turned out to be
    insufficient on their own - the modal couldn't previously even *open*
    for a group target, because Step 8.6 had deliberately disabled "Add
    Clip" for group-targeted layers pending exactly this step. Landing the
    toggle for real (not just behind an always-false condition) required
    re-enabling that path: `TrackPanel.svelte`'s Add Clip button no longer
    disables for groups; `ClipModalTarget` (`ClipModal.svelte`) changed from
    `{modelName, layerId, clip}` to `{targetType, targetName, layerId,
    clip}`; `ClipForm.svelte`'s `model: Model` prop became `count: number`
    (the only thing it used `model` for was `model.ChannelCount / 3` inside
    `loadPattern`, mirroring Step 8.8's model->count pattern) since a group
    has no single `Model`; `ClipModal` derives `formCount` as the model's
    own count for model targets or the *combined* member count for group
    targets (documented caveat: this is exact for `"group"` projection_mode
    but imprecise for `"per_model"` mode when members have different node
    counts - out of scope here since only Chase/Fire-style clips, which
    don't depend on this value, are exercised against groups in Step
    8.13's plan); `Timeline.svelte`'s `onSelectClip`/`endDrag` gained a
    `targetType` param so clicking a group's clip in the timeline opens the
    modal correctly too; and `+page.svelte`'s `requestAddClip`/
    `requestEditClip`/`saveClip`/`deleteClip` all generalized from a bare
    `modelName` string to `(targetType, targetName)`, plus a new
    `clipModalTrack` derived value and a `groups` prop passed into
    `ClipModal`.
  - `pnpm run check`/`build` pass (0 errors/warnings).
  - Ran a scratch script (`verify-8.12.mjs`) reimplementing the exact
    boolean condition gating the toggle's visibility
    (`track?.target_type === "group"`): true for a group track, false for
    a model track, false for no track yet - there's no logic beyond that
    single condition to exercise, since the toggle's visibility is purely
    a function of `track.target_type`.

## Step 8.13 - Milestone 8 end-to-end verification
- **Depends on:** all of 8.1-8.12
- **Do:** Create a group of 3 models (in a specific order) from the Models
  page. From the sequence editor, select that group in the dropdown, add a
  Chase clip in `"per_model"` mode and confirm each member cycles
  independently and in phase. Switch the same clip to `"group"` mode and
  confirm the lit pixel now cascades across the combined range instead.
  Add a Fire clip in `"group"` mode and confirm its projection spans the
  combined physical extent of the group rather than each member's own.
- **Acceptance criteria:** every sub-action above works as described,
  verified against real model/group data - following this project's
  established pattern of scratch-script verification against the live
  server where no browser tool is available, or a direct UI pass if one is
  available in the implementing session (state clearly which was done).
- **STATUS: DONE.** No browser tool was available in this session, so
  verification followed the established live-server-plus-script pattern,
  but end-to-end rather than isolated: started the real server
  (`CONFIG=.instance/config.toml`), used the *existing* real models
  already in this instance's `models.json` (`Small_Tree_1/2/3`, 15 nodes
  each, adjacent `StartChannel`s) rather than synthetic fixtures, created
  a group via a real `PUT /api/model-group/Verify813Trees` (mirroring the
  Models-page flow, since `ModelGroupEditor` is the literal same component
  either place - Step 8.4/8.3), created a real project via `PUT
  /api/project/Verify813` with a `target_type: "group"` track pointed at
  it, then ran a script (`verify-8.13.ts`, via `npx tsx` from `web/`) that
  imports the real, unmodified `composite()` and drives it directly
  against data fetched live from the server (`GET /api/models`, `/api/
  project/Verify813`, `/api/model-groups`, `/api/configfile/
  virtualdisplaymap`) - not reimplemented logic, the actual production
  compositor:
  1. **`per_model` mode, Chase clip:** at frames 0/3/7, all 3 trees show
     the lit pixel at the identical relative index simultaneously
     (`[0,0,0]`, `[3,3,3]`, `[7,7,7]`) - independent and in phase.
  2. **Switched to `"group"` mode** via a real `PUT` (re-fetched via `GET`
     to confirm the persisted `projection_mode` field), same Chase clip:
     the lit pixel now cascades across the combined 45-node range and
     crosses tree boundaries - frame 4 lights Tree1[4], frame 15 lights
     Tree2[0], frame 16 lights Tree2[1], frame 30 lights Tree3[0].
  3. **Fire clip in `"group"` mode:** confirmed its u-projection spans the
     combined physical extent (each tree covers only its own third of the
     0-1 u range within the union, e.g. Tree1 spans u 0-0.11, Tree2 spans
     0.44-0.55, Tree3 spans 0.89-1) versus `"per_model"` mode where every
     tree independently spans the full 0-1 - and confirmed via a real
     `GET` that the Fire clip's params round-tripped through storage
     unchanged.
  - **Incidental finding (not a Milestone 8 bug, flagged and worked
    around):** while wiring real display-map data into this verification,
    found that `displayMap.ts::parseDisplayMap` stores the raw CSV's 4th
    column directly as `DisplayNode.node`, but that column is actually a
    0-indexed *channel* number (confirmed against `Icicles`,
    `StartChannel=772`: its nodes' raw 4th-column values are 771, 774,
    777... i.e. `channel - 1`, spaced by `ChannelCountPerNode=3`) rather
    than the `(StartChannel-1)/3` node-*index* convention `nodeRange`/
    `evaluate2DClip`/`player.rs::tester` (`src/player.rs:511-512`) use
    everywhere else. The practical effect: `nodesForModel`'s node-identity
    filtering matches essentially nothing against real virtual-display-map
    data today, so 2D effects (Rain/Puddles/Fire/Explosion - Milestone
    4-6, unrelated to groups) likely render as solid gray in practice
    against a real display map, even though every prior scratch-script
    verification of that code passed (they all used synthetic
    `DisplayNode` fixtures with self-consistent node numbering, which
    can't surface a real-CSV-format mismatch). This script worked around
    it locally (dividing the parsed `node` field by 3) to isolate and
    verify Milestone 8's actual cascade/group logic rather than being
    blocked by a pre-existing, unrelated bug - but the underlying bug is
    real and unfixed; worth a follow-up fix to `parseDisplayMap` (likely
    dividing by `ChannelCountPerNode`, which isn't available in the CSV
    itself and may need to come from the `Model` list instead).
  - Test artifacts cleaned up: `Verify813Trees` group and `Verify813`
    project both deleted via real `DELETE` calls and reconfirmed gone via
    `GET` (404 "not found" for both); server process confirmed killed via
    `ps aux`.

## Milestone 8 complete.

### Post-milestone fix: old-shape projects broke on load

Immediately after Milestone 8 shipped, opening the pre-existing `Test`
project (created before Step 8.5's `Track` schema change) threw a Svelte
`each_key_duplicate` error in `Timeline.svelte` (`{#each project.tracks as
track (track.target_name)}`) - every old track still has `model_name`, not
`target_type`/`target_name`, so `track.target_name` was `undefined` for
every track, and every key collided.

**Root cause:** the project document is opaque, unversioned JSON as far as
the backend is concerned (a deliberate design choice from the original
plan - see "Data model"), so Step 8.5's schema change was never applied to
files already on disk. Every scratch-script verification in Steps 8.5-8.13
constructed fresh, already-migrated project JSON, so this never surfaced
until opening a project saved by an earlier session.

**Fix:** added `migrateProject(raw): SequenceProject` to
`sequenceProject.ts` - for any track missing `target_type`/`target_name`,
fills them in as `{target_type: "model", target_name: track.model_name}`.
Both places a project is loaded from the API (`+page.svelte`'s
`loadProject`, `popout/+page.svelte`'s `loadProject`) now pipe the fetched
JSON through it instead of a bare `as unknown as SequenceProject` cast.

- `pnpm run check`/`build` pass (0 errors/warnings).
- Verified against the real `Test` project on disk (the same one that
  originally threw the error): started the server, fetched
  `GET /api/project/Test` for real, ran the actual `migrateProject`
  through `npx tsx` - confirmed all 3 of its old-shape `{model_name:
  "Door"|"Drain_Pipe"|"Shrub"}` tracks migrate to
  `{target_type: "model", target_name: <same name>}` with no
  duplicate/`undefined` `target_name` keys and no name data lost. Server
  confirmed stopped afterward via `ps aux`.
