# The layout model

The layout says where every light is and how it's wired. Its types are in
`crates/ledplayr-layout`, and are generated into the web app's client like the rest of
the API. Shapes, which make the lights, are only in the web app, in
`web/src/lib/shapes`.

## Lights are the truth

A model's `nodes` are its lights' positions, in metres, relative to the model, and in
data order: node 0 is the first on the wire. Everything that uses the layout, from the
preview to effects, baking, tests and playing, reads `nodes`, and nothing else.

```rust
pub struct Model {
    pub id: String,
    pub name: String,
    pub channels_per_node: u32,
    pub shape: Option<serde_json::Value>, // only the web app reads it
    pub nodes: Vec<Vec3>,                 // metres, in data order
    pub strands: Vec<u32>,                // lights in each strand, adding up to nodes.len()
    pub placement: Placement,             // position, and XYZ Euler angles in radians
    pub submodels: Vec<Submodel>,
}
```

`shape` is the settings the web app made `nodes` from, so it can make them again when
they're changed. The server stores it without looking at it, so a new shape, or a new
setting on one, never needs a server change. Models imported from xLights have no shape,
and work the same.

`strands` splits the lights into runs, such as the strands of a tree or the rings of a
spiral. Submodels can choose whole strands, and effects that run down each strand, such
as Rain along the wire, use them.

## Shapes

`shape.ts` has the six shapes: Path, Arc, Round, Grid, Drops and Drawing. `generate`
turns one into `nodes` and `strands`. Every wired shape is first made into wires
(`wire.ts`), with lights spaced evenly along each, so they're the same distance apart
whatever the curve.

A shape's counts, such as the lights in each ring, are saved as a list, even when they're
all the same. "Share out by length" fills the list in once. If it were a rule applied
every time, dragging the outline would move lights from ring to ring, and change what
submodels cover.

When a shape changes, `reshape.ts` makes its lights again. Submodels keep the lights and
strands that still exist, even if that leaves one empty, because groups and projects may
use them. Lights that no longer exist are taken off controllers.

A Drawing gives each light an ID that never changes, so a submodel follows a light
that's moved, or renumbered by a change in the data order.

### Recognising shapes

Imported models are only lights. `recognise.ts` tries each shape, fits its settings to
the lights, and keeps it if it lines up closely enough, with the same data order. The
fitting is least squares: Horn's method to line two sets of points up, and
Levenberg-Marquardt for everything that's a matter of degree, such as an outline's
radii or a spiral's turns (`align.ts`, `fit.ts`). The page then shows how far the new
lights are from the old, so the user decides.

### Tracing

A Path can be traced by clicking along the house. `tracing.ts` turns the points clicked,
which are in the world's space, into a new line, positioned at the first point, with its
lights 4cm apart. Tracing more from a line's last point puts the new points into the
model's own space, through the inverse of its position and turn, and keeps its lights as
far apart as they were.

## Submodels and groups

```rust
pub struct Submodel { pub id: String, pub name: String, pub selection: Selection }
pub enum Selection { Nodes(Vec<u32>), Strands(Vec<u32>) }

pub struct Group { pub id: String, pub name: String, pub members: Vec<GroupMember> }
pub enum GroupMember {
    Model { model_id: String },
    Submodel { model_id: String, submodel_id: String },
}
```

A submodel's lights are indices within its model, and may overlap other submodels. A
group's order matters: effects that run across a group run through the members in order.

Everything refers to models by ID, and shows them by name, so renaming a model never
breaks a group, a project or a test.

## Controllers and wiring

```rust
pub struct Controller {
    pub id: String,
    pub name: String,
    pub address: Ipv4Addr,
    pub enabled: bool,
    pub wiring: Vec<WiringEntry>, // in data order, from the controller
}
pub enum WiringEntry {
    Model { model_id: String, range: Option<NodeRange> }, // range: part of a model
    Skip { skip: u32, channels_per_node: u32 },          // lights that are always off
}
```

`Layout::validate` checks that everything refers to something that exists, that IDs are
unique, that strands add up, and that ranges are inside their models. The server refuses
a layout that doesn't pass.

## There are no show-wide channel numbers

xLights gives every model a start channel, and every controller output a range of
channels. Resizing one model then moves everything after it, and every sequence made
before is wrong. LEDPlayr has none of this:

- A sequence's frames are described by its own **channel map**: where each model's
  lights are in the frame, by model ID.
- A controller's data is made by walking its wiring, and copying each model's lights out
  of the frame using the sequence's map.

```rust
pub struct ChannelMapEntry {
    pub model_id: String,
    pub channel_offset: u32,
    pub node_count: u32,
    pub channels_per_node: u32,
}
```

So moving a model to another controller, or reordering a controller, changes no
sequence. `ControllerPlan` (`wiring.rs`) works out once per sequence which channels go
where, as runs to copy, and then `apply` builds each frame's data with a few copies.

When the layout and a sequence disagree, the plan does what it can. Lights the sequence
has no data for, such as a new model, or lights added to one, stay off. Data for lights
that no longer exist is ignored.

### Where channel maps come from

- **Baked sequences** use `ChannelMap::packed`: every model, in layout order, one after
  another. The web app composes frames in the same order, so the bake is the composed
  frames as they are.
- **Imported sequences** were made by xLights, with its channel numbers. The importer
  works out a map from them and saves it in the layout as `imported_channel_map`. Any
  sequence without a map of its own uses that one.

Channel maps are stored in the database by a hash of their contents, so sequences baked
for the same layout share one.

## The fingerprint

`Layout::fingerprint` is a hash of everything that changes what a sequence looks like:
each model's ID, channels, lights, placement and submodels, and the groups. Names,
shapes and wiring are left out, as they don't change what any effect draws.

A baked sequence keeps the fingerprint of the layout it was baked for. If the layout's
is different now, the sequence is out of date, and can be baked again from its project.
Imported sequences have no project, so they're never out of date: there's nothing to do
about it.

`revision` is different. It goes up on every save, and stops two saves overwriting each
other, and a bake from finishing against a layout it wasn't composed for.
