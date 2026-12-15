# The layout

The layout is where each light is, in metres, and how it's wired. Sequences are made
for it, and played through it. It's set up on four pages: Layout & Groups, Submodels,
Controllers and Test Lights.

## Models

A model is one prop: an arch, a tree, a matrix, a roofline. It has a name, a list of
lights in the order the data runs through them, and a position and turn in the layout.
Most models also have a shape, which makes the lights for you. Change the shape and
the lights are made again.

On the Layout & Groups page, **Add** gives a model of any shape:

| Shape | Settings | For |
|---|---|---|
| **Path** (Line, Frame, Star) | Points, open or closed, straight or curved, and parts without lights | Rooflines, door frames, stars |
| **Arc** (Arch, Circle) | Width, height and how far round it goes | Arches, hoops |
| **Round** (Cone, Cylinder, Dome, Sphere) | An outline turned around the middle, how far round, how deep, and how the lights wind over it | Trees, wrapped pipes, shrubs |
| **Grid** (Matrix) | Columns, rows, panels and their size | Matrices |
| **Drops** (Icicles) | A path, the lights in each drop and the distance between them | Icicles |
| **Drawing** | Lights drawn on squared paper, in layers | Signs, reindeer, anything else |

Some details that are easy to miss:

- **Every shape says where its data starts,** which way it runs, and whether every other
  strand runs back the other way. **Data order** in the view shows it: the first light
  of each model has a white square behind it, the data runs from blue to yellow, and
  white lines show where it goes on to the next model on the same controller.
- **Rings, strands and drops** can each have the same number of lights, or a different
  number each. "Share out by length" fills in different numbers from a total, by how
  long each is. It's done once, when you press it, so changing the outline afterwards
  doesn't move lights between rings.
- **Sizes are what you'd measure.** An arch's width and height are of the lights, and a
  drop's length comes from its lights and the gap between them.
- **A grid** fills each panel before the next. Panels usually run back the other way on
  every other row, upside down, which is how they're chained. If yours aren't, give each
  panel its own starting corner.
- **A drawing** has no edges, so adding to any side never moves what's there. Each light
  keeps its identity, so submodels follow it when it's moved.

Select a model by clicking it, or in the Models list. Then:

- **Move** and **Turn** drag it in the view, and **Shape** drags the shape's handles.
  **Snap** moves in steps of 5 cm and turns in steps of 15°. Position and turn can also
  be typed in.
- **Resize** scales it, lights and all.
- **Duplicate** copies it.
- **Delete** says what uses it first: the controllers it's wired to, the groups it's in,
  and the projects with layers for it.

Changes aren't kept until you press **Save**, and **Undo** and **Redo** go back and
forth through them.

### Models without a shape

Models imported from xLights are just lights, with no shape. They play and sequence
like any other. To change one, **Rebuild as a shape** works out the shape closest to
the lights, such as an arch or a matrix, and shows the old lights in pink beside the
new ones, with how far apart they are. Keep the new ones, or go back.

## Meshes

A mesh is a 3D model, such as a scan of your house, shown behind your lights on the
Layout page and in the sequence editor. Add one under **Meshes**. It must be glTF
(`.glb` or `.gltf`), which most scanning apps can export. Scans are often very large,
so compress one first:

```bash
pnpx @gltf-transform/cli optimize house.glb house-small.glb --compress draco --texture-compress webp
```

Then place it so the lights sit on it. If its colours come out too light or too dark,
change its **Gamma**: 1 shows them as they are, and more darkens them.

With a mesh, models can be fitted to the house:

- **Trace** makes a new path by clicking along the house, such as along the gutter.
  Enter finishes, and Backspace takes off the last point.
- **Trace more from the last point** carries on an existing path.
- **Stick to house** puts a path's or icicles' points on the house as they're dragged.

## Submodels

A submodel is part of a model, such as a reindeer's nose, or the top half of a tree.
It can be sequenced on its own, while the whole model can still be sequenced too, and
both show at once.

On the Submodels page, choose a model to see it, with the lights already in a submodel in
orange. Point at a submodel in the list to show its lights in blue. The page says how
many lights aren't in any submodel. Name a new submodel and **Start selecting**. In
**Select**, click lights or drag a rectangle over them, and **Orbit** to look around.
Hold Alt as you drag, or Ctrl, to take the lights in the rectangle away instead. On a Mac,
hold Option or Cmd.
For a model with strands, such as a tree, **Whole strands** chooses strands instead of
lights, and they stay chosen if the number of lights in them changes. Submodels can
overlap, and don't have to cover the whole model.

## Groups

A group is several models, or submodels, that the sequence editor can treat as one,
running one effect across all of them. A wave can then move along the whole roofline,
rather than starting again on each part.

On the Layout & Groups page, **New group** starts one, with the selected model in it.
Click models in the view or the list to put them in or take them out, or add a model or
submodel from the list under the group. The order of a group matters to some effects,
such as a chase along a line of models, and can be changed with the arrows.

## Controllers

A controller is what the lights are plugged into. LEDPlayr sends to it over the network
using DDP, which most controllers that work with FPP or xLights understand.

On the Controllers page, give each a name and its IP address, and list what's wired to
it, in order, starting from the controller. Drag them, or use the arrows, to change
the order. If there are lights on the wire that aren't part of a model, add **Lights to
skip** in their place, and they're always sent as off.

A model is usually wired to one controller, which can also be chosen on the Layout
page. A whole model on more than one list shows **Wired more than once**, as it's
probably a mistake. A controller that's turned off isn't sent anything.

There are no start channels to work out. Each controller's data is made from its own
wiring, so moving a model to another controller, or changing the order, doesn't change
any sequence.

## Changing the layout after making sequences

A sequence is baked for the layout as it was. Rewiring, renaming and turning controllers
on or off never change how it plays. But moving a model, changing its lights, its
submodels or a group can change what the effects would have done, so the sequence is out
of date. If a model has more or fewer lights than when it was baked, extra lights stay
off, and lights that are gone are left out.

The Layout page says how many sequences are out of date, and **Bake them all again** on
the Sequences page bakes each from its project. See
[Sequences](Sequences.md).

Sequences imported from xLights can't be baked again, so change their models with care.

## Test Lights

The Test Lights page sends tests to the lights, so you can check the wiring. Choose
every model, or one model, submodel or group, and what it shows:

- **Solid:** every light one colour.
- **Chase:** a few lit lights running along it, which shows which way the data runs.
- **Pattern** and **Moving:** a spread of colours, standing still or moving.
- **Off.**

A group's members are tested as one string of lights, in the group's order. Where
tests overlap, the last one changed shows. The preview shows them on the layout, and
**Start test** sends them to the real lights. The step sets how fast they move.

### Cameras

A camera is a saved view of the layout. Choose where to look from in **View from**,
move the view, and **Save as** a name. The sequence editor's preview can look from
any camera, and a 2D effect can be drawn on the lights as seen from one.
