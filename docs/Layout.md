# Layout — Implementation Plan

## Background

LEDPlayr's internal model is currently FPP's. Models, outputs and node positions are
stored in the formats xLights uploads, and the player and UI read them directly. The
only way to get a layout is to make one in xLights.

This plan replaces that with a first-party **Layout**: models built from shapes in the
UI, placed in 3D, and wired to controllers. xLights becomes something you import from
once, using a separate tool, rather than something LEDPlayr has to look like.

These decisions are settled, and every milestone assumes them:

- **The internal model changes first.** The FPP endpoints are removed in Milestone 1,
  not kept working alongside it.
- **FSEQ stays** as the internal format for rendered sequences.
- **The new concept is called Layout.** `Scene` keeps its current meaning, a saved
  camera view.
- **Duplicating a model makes an independent copy**, including its submodels. There
  are no linked instances.
- **Changing a model's light count warns first** if it would affect submodels.
- **Importing is a one-off migration.** Once imported, LEDPlayr owns the data.
- **Positions are in metres.** xLights units have no fixed real size, so an import needs
  a scale factor.
- **A shape's light count is always what's saved.** Spacing is shown, and can be used to
  work out a count, but resizing a shape never changes how many lights it has.
- **Placed models have no scale.** Stretching a model would make its spacing wrong.
  Scaling a shape changes its settings. Scaling a model without a shape moves its nodes.
- **Models remember their strands**, so a ring, row or drop can be targeted directly.
- **Skipped lights belong to the wiring.** A model only contains lights you can see.
- **Sequences record the layout they were baked from**, so the UI can say when one is out
  of date.

## The model

| Concept | Holds |
|---|---|
| **Model** | ID, name, optional shape and its settings, ordered nodes in local space, strands, submodels |
| **Placement** | The model's position and rotation in the layout |
| **Controller** | ID, name, address, enabled, and an ordered list of wired models and skipped lights |
| **Channel map** | Which model each range of channels in a sequence belongs to |

```ts
interface Model {
  id: string;
  name: string;
  channels_per_node: number;
  shape: Shape | null; // null for imported and custom models
  nodes: Vec3[]; // metres, local space, in data order
  strands: number[]; // lights in each strand, in data order; adds up to nodes.length
  placement: { position: Vec3; rotation: Vec3 };
  submodels: Submodel[];
}

// Both use indices within the model
type Submodel = { id: string; name: string } & ({ nodes: number[] } | { strands: number[] });

interface Controller {
  id: string;
  name: string;
  address: string;
  enabled: boolean;
  wiring: WiringEntry[];
}

type WiringEntry =
  // `range` is only needed when a model is split, or has skipped lights part-way along
  | { model_id: string; range?: { start: number; count: number } }
  | { skip: number; channels_per_node: number }; // always sent as off

// One per distinct arrangement; each sequence points at the one it was rendered with
type ChannelMap = {
  model_id: string;
  channel_offset: number;
  node_count: number;
  channels_per_node: number;
}[];
```

### Nodes are the truth, shapes generate them

Everything downstream (effects, preview, bake, playback) uses `nodes`. `shape` exists
so the editor can regenerate them. The generator runs in the browser and the backend
stores `shape` without interpreting it, as it already does for sequence projects.

Node order is data order: node 0 is the first light on the wire.

### Shapes

Six shapes cover most props. Circles are full arcs, and stars and polygons are ready-made
paths.

| Shape | Settings | Example |
|---|---|---|
| **Path** | Points, open or closed, straight or curved, and any parts without lights | Door frame, roofline |
| **Arc** | Width, height, angle | Arch, hoop |
| **Round** | Outline, sweep, depth, winding | Tree, wrapped pipe, shrub |
| **Grid** | Columns, rows, panels, size | Matrix |
| **Drops** | A path, lights in each drop, distance between lights | Icicles |
| **Drawing** | Lights on squared paper, in layers, and the distance between squares | Sign, reindeer |

**Round** is any outline turned around a vertical axis:

- **Outline:** a list of height and radius points, joined by straight or smooth lines. Two
  points make a cylinder or cone. More make a sphere, vase or shrub. Each point is a drag
  handle, so narrowing the top of a tree and widening the base of a shrub are the same
  action. Cylinder, cone, dome and sphere are starting points, not separate shapes.
- **Sweep:** the start angle and how far round it goes, for props against a wall.
- **Depth:** front-to-back size relative to width, for oval props.
- **Winding:** how the lights run over the surface.
  - *Spiral:* number of turns and total lights. Needs a full sweep, because the wire has
    to go all the way round.
  - *Rings:* number of rings and the lights in each.
  - *Strands:* number of strands and the lights in each, running top to bottom.

Every shape also sets its data order: which end it starts from, which direction it runs,
and whether alternate strands are reversed.

Rings, strands and drops can all have the **same number of lights or different numbers**.
Ready-made props usually have the same number, while one string wound round a cone has
fewer on the smaller rings. Either way, the shape saves a count for each one:

- *Same* sets every count to one value.
- *Different* lets each count be edited. "Share out by length" fills them in from a total,
  in proportion to the length of each ring, strand or drop.

Sharing out is something the user does, not a rule that's reapplied. Otherwise dragging the
outline would move lights between rings, and change which lights a submodel covers.

Lights are placed at equal distances along the wire within each strand. For a ring, the
last light doesn't overlap the first. For an open strand, there's a light at each end.

Measured from the local instance, these are the test cases for Round:

| Model | Outline | Sweep | Winding |
|---|---|---|---|
| Drain Pipe | Cylinder, tilted using its placement | Full | Spiral, 20 turns, 200 lights |
| Shrub | Smooth: widest near the base, almost closed at the top. Oval, about 1.3 times as deep as it is wide | About 198° | 7 strands of 20 |
| Small Tree | Cone | Full | Spiral, 15 lights |

**Arc** sizes are of the part that's drawn, so they match what you'd measure.

**Grid** finishes each panel before the next. Every other row of panels can run the opposite
way with its panels upside down, which is how they're usually chained. If they don't follow
that pattern, each panel can be given its own starting corner. The local Matrix needs this:
its fourth panel starts at the bottom left instead of the top left.

**Drops** are evenly spaced along their path, with one at each end. A drop's length comes from
its lights, as real icicles have the same gap between lights whatever their length.

**Drawing** is for anything that doesn't match another shape. It's like a custom model in
xLights, but lights are drawn instead of being numbered by hand. The paper has no edges, so
adding to any side never moves what's already there. Each light has an ID, so submodels follow
it when others are added or it's moved.

### There are no show-wide channel numbers

Today a start channel ties together models, outputs, submodels and sequences, so
resizing one model shifts everything after it. Instead:

- A **sequence** is read using its own channel map.
- A **controller's** data is built by walking its wiring and copying each model's
  nodes out of the frame.

Moving a model to another controller therefore needs no changes to any sequence. If a
model's light count has changed since a sequence was rendered, extra lights stay dark
and surplus data is dropped. Editor sequences can be re-baked to fix that. Imported
ones can't.

## Guiding principles

1. **One source of truth.** The `(StartChannel - 1) / 3` rule and the display map
   parser end up in the importer and nowhere else.
2. **Reference by ID, display by name.** Layers, groups and tests currently use model
   names, so a rename breaks them.
3. **The API is designed for LEDPlayr's UI.** No FPP field names, and no `GET` that
   changes state.
4. **No compatibility shims in the server.** Old data comes in through the conversion
   tool in Milestone 1, or is recreated.

Do not start a milestone until the previous one's success criteria are met.

---

## Milestone 0 — Baseline

**Goal:** A known-good version to go back to, since Milestone 1 breaks xLights uploads.

**Status:** Partly done. The `pre-layout` branch and a backup of the instance are kept.
Still to do, with the real lights and xLights: play a sequence on the controllers from
`pre-layout`, and record an xLights upload. The Milestone 6 importer records every upload
it gets, so a first real upload to it is the recording.

### Tasks
1. Commit the current work and keep it as a branch, `pre-layout`. Any live show should
   run from this until Milestone 2 is done.
2. Back up the instance's database and storage directory.
3. Record a full xLights upload against that version (discovery, outputs,
   models, display map, sequences, media). Milestone 6 is built from this recording,
   and it's much harder to get once the endpoints are gone. The Milestone 6 importer
   records every upload it gets, so it can make this recording too.

### Success criteria
- The `pre-layout` build plays a sequence on real controllers.
- The recording includes request and response bodies for every call xLights made.

---

## Milestone 1 — New internal model

**Goal:** The backend, player and UI run on the new model, with existing layouts
converted. No new editing features.

**Status:** Done.

### Tasks
1. Turn the repo into a Cargo workspace and add a `ledplayr-import` crate.
2. Add the layout types and storage. Keep the layout in one document, written
   atomically, so models and wiring can't get out of step.
3. Add a `channel_maps` table, and a reference to it from `sequences`. Also store a
   fingerprint of the layout when baking. It covers node positions and placements as well
   as light counts, since moving a model changes how 2D and 3D effects look on it.
4. Add an endpoint to read and save the whole layout. Saving needs the revision that was
   read, so two people can't undo each other's changes. Replace the FPP-shaped
   system info, sequence metadata and playlist types with first-party ones.
5. Write the conversion in `ledplayr-import` as a plain function from FPP files to a
   layout, with a command that runs it on a storage directory:
   - Combine `models.json` and the display map into models. Make nodes local to each
     model, and put the offset in its placement.
   - Turn each output's channel range into an ordered list of models. Report any
     range that doesn't line up.
   - Convert positions to metres using a scale given to the command. For the local
     instance this is about 0.151, based on the Matrix having 10mm spacing. Apply the same
     scale to house meshes and saved camera positions, or they'll no longer line up.
     3D effect settings that use distances, such as speed, need converting too.
   - Split a model into strands where there are unusually large gaps between lights, if
     that gives strands of equal length. xLights' own string counts don't reliably match
     the physical prop: the Drain Pipe is one spiral, but is stored as 20 strings.
   - Make submodel nodes relative to their model. Point groups and project targets at
     IDs.
   - Create one channel map from the old start channels, and attach it to every
     existing sequence.
6. Rework the player to build each controller's data from its wiring. This replaces
   the current demuxer and its offset and padding logic. Skip disabled controllers.
   The player ignores that flag today.
7. Rework the tester the same way, so tests target model IDs.
8. Move the UI and compositor to the new types. Bake creates its channel map from the
   layout it rendered.
9. Change bake to send frames as binary. They are currently a JSON array of numbers
   under a 5 MB request limit, which a short sequence can exceed. Review the same
   limit for uploads.
10. Remove the FPP endpoints, discovery and the `multicast` option from the server.
    Update the README, which lists xLights integration as a feature. Milestone 6 needs
    this code, so get it from the `pre-layout` branch (`src/fpp.rs` and `src/web/fpp.rs`).

### Details to watch
- **Display map channels start at 0**, while `StartChannel` starts at 1.
  `parseDisplayMap` used to treat both as starting at 1, which numbered every node one
  too low. That's fixed, but submodels saved before the fix need 1 adding to their nodes.
  This has already been done for the local instance, so don't do it again there.
- **Padding:** xLights can round up a sequence's channel count. The local instance has
  5980-channel sequences for a 5979-channel layout. Require a sequence to have *at
  least* the channels its map needs, not exactly that many.
- **FSEQ files uploaded by hand** have no channel map. Use the imported one if the
  file is large enough for it. Otherwise reject the file and explain why.
- **FSEQ variants:** accept only v2, zstd, non-sparse files, and check at upload.
  Others are accepted today, then fail or play wrongly.
- **FSEQ block count:** the parser shifts the high bits of this 12-bit value by 8
  instead of 4, so it misreads files with more than 255 blocks.

### Success criteria
- Converting a copy of the local instance gives 12 models and 8 controllers. One
  controller has 2 models and one has 4.
- For each existing sequence, the new player sends every controller the same bytes as
  `pre-layout`. Check this with captured output, not by eye.
- Moving a model to a different controller and replaying an *unchanged* sequence
  lights that model correctly.
- Renaming a model breaks no groups, submodels or projects.
- `grep -rn "StartChannel" src web/src` finds nothing.

---

## Milestone 2 — Layout page

**Goal:** Arrange and wire existing models without touching channel numbers.

**Depends on:** Milestone 1.

**Status:** Done.

### Tasks
1. Add a Layout page showing every model and the existing house meshes in 3D.
2. Select a model and move or rotate it, using Threlte's `TransformControls` (already
   installed) or typed values. Offer a resize for models without a shape, which moves
   their nodes.
3. Rename, duplicate and delete models. Before deleting, list the groups, layers and
   controllers that use the model.
4. Wiring: add models and skipped lights to a controller and reorder them by dragging.
   Show models that aren't wired, or are wired twice.
5. Show data order in 3D, with the first light marked and a gradient along the wire.
6. Move wiring into this page, or link the two closely. Milestone 1 replaced the Outputs
   page with a Controllers page, where wiring is edited as a list.
7. List every sequence that's out of date, and offer to re-bake them together. The
   Sequences page already shows this for one sequence at a time.
8. Undo and redo.

### Success criteria
- Moving a model updates the sequence editor's preview.
- A duplicate has its own submodels. Editing one copy doesn't change the other.
- Reordering two models on a controller changes the bytes sent to match.

---

## Milestone 3 — Shapes

**Goal:** Build a model from scratch, without xLights.

**Depends on:** Milestone 2.

**Status:** Done.

### Tasks
1. Add a generator for each of the five shapes, as pure functions from settings to nodes
   and strands. See [Shapes](#shapes).
2. Add drag handles that **change settings**, rather than moving nodes, so every other
   setting can still be changed afterwards.
3. Place lights by distance along the wire, not by angle. xLights appears to space a
   spiral by angle: on the local Small Trees, lights are 2.5 times closer together at the
   top than at the bottom. Real strings aren't like that.
4. Show the spacing next to the light count, with an option to work out the count from a
   spacing.
5. Let submodels be defined by strand, as well as by picking lights.
6. When a change affects submodels, name them and ask before applying it. Keep the
   lights or strands that still exist.
7. Add "Rebuild with a shape" for imported models. It replaces the nodes but keeps the
   model's ID, so groups, wiring and sequences still work. Compare the old and new
   positions in 3D first, and warn if the light count is different.

### Success criteria
- Drag in a cone with a spiral winding, narrow the top, then change the turns, light count
  and winding. The narrow top is kept throughout.
- On a cone spiral, the distance between neighbouring lights measured along the wire is
  constant, to within rounding. Cover this with a unit test.
- The Drain Pipe and Shrub can each be rebuilt as a Round shape that closely overlays the
  imported nodes, with the same data order.
- Sharing 100 lights between rings on a cone gives smaller rings fewer lights, adds up to
  exactly 100, and doesn't change when the outline is dragged.
- A submodel defined as "ring 3" still covers ring 3 after the lights per ring change.
- A model made this way can be wired, tested, sequenced, baked and played.
- A fresh install with no xLights data can reach a playing sequence.

---

## Milestone 4 — Custom models

**Goal:** Props that don't match a standard shape.

**Depends on:** Milestone 3.

**Status:** Done. Drawings are edited on squared paper, in layers, and the imported
Reindeer and Merry Xmas sign can be rebuilt as them. Lines can be traced on the house,
carried on from their last point, dragged along it, and have gaps. Finding the house
under the mouse is done by the graphics card; with a software renderer it took about
half a second a click, so it's worth checking it feels quick on a real machine.

Moving single lights around in 3D was part of this, but it's hard to judge depth, and the local
Reindeer and Merry Xmas sign both turned out to be layers of a grid.

### Tasks
1. Add the Drawing shape, and an editor for it next to the 3D view:
   - Click or drag to add lights. They follow on from whichever light is chosen, so one can be
     added part-way along.
   - Erase lights, and select them to move, copy, reverse or renumber them.
   - Show the layers in front and behind faintly. Clicking a light in 3D finds it on the paper.
2. Rebuild imported custom models as drawings, with their order and submodels.
3. Trace a Path by clicking along the house, a little way out from its surface. A line can
   be carried on from its last point, with the same spacing.
4. Drag a path's points along the house. The graphics card finds where the house is, as
   scans are too big to search quickly.
5. Support gaps, where the wire continues but has no lights. Lights are spaced along the
   parts that have them.

### Success criteria
- The Reindeer and the Merry Xmas sign can be rebuilt as drawings, in the same place and with
  the same data order. The Reindeer keeps its four submodels.
- Adding a light in the middle of a drawing doesn't change which lights a submodel covers.
- Trace a roofline on a house mesh, then change the light count without redrawing it.

---

## Milestone 5 — Imported sequence clips

**Goal:** Move an xLights show into the editor gradually.

**Depends on:** Milestone 1.

**Status:** Done. A project with only `coloured_house` as a clip bakes to the same
bytes as the original, and a layer over the Matrix changes only the Matrix. Frames are
sent to the editor uncompressed, which is slow from a Pi over Wi-Fi; that's in the
backlog.

An imported FSEQ is finished frames with no effects to edit. This lets one sit on the
timeline so new effects can be layered over it and replace it bit by bit.

### Tasks
1. Add a clip type that plays frames from an existing sequence, using that sequence's
   channel map to match its data to models.
2. Add an endpoint that serves ranges of frames as binary. The server reorders them into
   the current layout's order, so the browser never needs channel maps, and lights the
   sequence doesn't cover are off.
3. Allow the clip to be trimmed, offset and limited to its layer's target. Handle a
   project with a different step time. Add an **Everything** target, as an imported show
   usually covers every model.

### Success criteria
- A project containing only an imported clip bakes to the same model colours as the
  original.
- A layer above it replaces one model's lights and leaves the rest unchanged.

---

## Milestone 6 — xLights importer

**Goal:** Move a show over straight from xLights, without handling files.

**Depends on:** Milestone 1, and the recording from Milestone 0.

**Status:** Built, but not yet tried with xLights. `ledplayr-import xlights` keeps every
request it gets, with its body, so the first real upload is the recording. A recording
made from the local `.instance-pre-layout` files replays to the same models, controllers
and channel map as `convert`. Still to confirm with xLights: that it finds the importer,
that it uses port 80, and that it uploads using the endpoints the old version answered.

### Tasks
1. Extend `ledplayr-import` to appear as an FPP on the network and accept an upload.
2. Collect everything locally, and answer anything xLights reads back from what's been
   collected. Don't touch LEDPlayr yet.
3. Convert FSEQ variants the server doesn't accept.
4. Show a summary and ask before importing: models, controllers, sequences, media and
   anything unsupported.
5. Import using LEDPlayr's public API only.
6. If a layout already exists, offer to add to it or replace it, and say what a
   replacement would affect.

### Details to watch
- Discovery replies contain an IP address but no port, so xLights is expected to use
  port 80. Confirm this from the recording. The default is to run the importer on the
  same device, with LEDPlayr on another port.

### Success criteria
- Replaying the recording gives the same layout as Milestone 1's conversion command.
- Cancelling at the summary leaves LEDPlayr unchanged.
- `ledplayr-import` doesn't depend on the server crate.

---

## Not in this plan

- Converting xLights effects into LEDPlayr effects
- Linked copies of models
- RGBW and single-channel effects. `channels_per_node` is stored so these can be added
  later, but the compositor stays RGB.
- Output protocols other than DDP
- Outlines that aren't round or oval, such as a square-based pyramid
