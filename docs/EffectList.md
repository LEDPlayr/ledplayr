# One List of Effects — Plan

## Background

The sequence editor has three separate families of effects, each with its own tab:

- **1D:** Solid, Chase, Pattern and Moving Pattern, which run along a model's lights in
  data order.
- **2D:** fifteen effects that run across the picture a camera sees, such as Rain, Fire
  and Ripples.
- **3D:** four effects that run through the space the lights are in, such as Shockwave
  and Orbit.

Splitting them like this hides gaps and duplicates. There's a 2D Twinkle but no way to
twinkle individual lights. Ripples (2D) and Shockwave (3D) are the same idea under
different names, as are Plasma and Volumetric Noise, and Spiral and Orbit.

Importing the local xLights sequences showed what's missing. The trees are green with
coloured twinkles, and the Drain Pipe is a barber's pole of four colours. Neither can be
made in the editor.

This plan replaces the three tabs with one list. Each effect works in whichever
dimensions make sense for it, and the user chooses which one to use.

`docs/Effects.md` is the earlier plan that added the 2D and 3D effects. Its principles
still apply, especially the first one: **every effect is a pure function of time**, so
any frame can be drawn without drawing the ones before it.

## The model

### Where an effect runs

| Where | Shown as | Runs over | Example |
|---|---|---|---|
| Each light | `any` | Nothing; every light does its own thing | Twinkle |
| Along the wire | `1D` | Each light's place in the data order | Chase |
| Across the view | `2D` | Where each light appears to a saved camera | Fire |
| Through the space | `3D` | Each light's real position, in metres | Shockwave |

Effects that don't use position at all, such as Solid or Twinkle, look the same however
they're run. They're shown as `any`, with no choice to make.

### Effects

An effect has a name, a group, the dimensions it supports, and its settings. Most
settings are shared between dimensions. Direction is the usual exception:

- **1D:** along or against the wire
- **2D:** an angle across the view
- **3D:** an axis or direction in space

The editor keeps the effects as a list in one place, which the picker, the clip form and
the compositor all use.

### Clips

A clip's effect is saved as:

```json
{
  "kind": "effect",
  "effect": "stripes",
  "dimension": "3d",
  "params": { "colors": [...], "width": 0.2, "axis": "y" },
  "projection_scene": null
}
```

How fast an effect runs is the clip's **Speed**, which speeds up time for the whole clip.
Effects don't have a speed of their own, unless it means something else. In Ripples,
Meteors and Fireworks it's how fast each ring or meteor travels, separately from how often
they appear. Projects from before version 3 had both, and the effect's is folded into the
clip's when they're loaded.

`projection_scene` is only used in 2D. Imported clips (`kind: "imported"`) aren't
effects, and stay as they are.

Projects saved before this change are converted when they're loaded, the same way old
audio tracks are converted by `normalizeProject`. Nothing writes the old format again.

### Choosing an effect

The clip form starts with one picker instead of three tabs. It's a list that can be
searched by typing, in groups such as *Basic*, *Movement*, *Nature*, *Music* and
*Celebration*. Each row shows the dimensions it supports on the right:

```
┌───────────────────────────────────────┐
│ 🔍 twi                                │
├───────────────────────────────────────┤
│ BASIC                                 │
│  Twinkle                 [ any ]      │
│ MOVEMENT                              │
│  Stripes          [1D] [2D] [3D]      │
│  Meteors          [1D] [2D] [3D]      │
│ NATURE                                │
│  Rain             (1D) [2D] [3D]      │
└───────────────────────────────────────┘
```

Dimensions it supports are small outlined pills, and the rest are faint with no border.
It works from the keyboard: arrow keys to move, Enter to choose, and typing to filter.

Once an effect is chosen, a row of buttons chooses the dimension. They're labelled in
words: *Along the wire*, *Across the view*, *Through the space*. 2D also shows the
choice of camera.

### The effects

| Effect | Group | any | 1D | 2D | 3D | Notes |
|---|---|---|---|---|---|---|
| Solid | Basic | ✓ | | | | Exists |
| Twinkle | Basic | ✓ | | | | New. Lights fade in and out in colours from a palette. The 2D one becomes this. |
| Sparkle | Basic | ✓ | | | | New. Lights flick fully on and off. |
| Strobe | Basic | ✓ | | | | New. Everything flashes together. |
| Fade | Basic | ✓ | | | | New. In or out, from one colour to another. |
| Colour Wash | Basic | ✓ | ✓ | ✓ | ✓ | New. Fades through a palette over time, or across the lights. |
| Random Colours | Basic | ✓ | | | | New. Each light changes to a random colour from a palette. |
| Chase | Movement | | ✓ | | | Exists |
| Pattern | Movement | | ✓ | | | Exists, with Moving Pattern as an option of it |
| Stripes | Movement | | ✓ | ✓ | ✓ | New. Bands of colour. In 3D, stripes that spiral around an axis make a barber's pole on any round prop. |
| Bars | Movement | | ✓ | ✓ | ✓ | 2D exists. A wipe that fills along the wire, across the view or through space. |
| Meteors | Movement | | ✓ | ✓ | ✓ | 2D exists |
| Spiral | Movement | | | ✓ | ✓ | Spiral (2D) and Orbit (3D) merged |
| Rain | Nature | | ✓ | ✓ | ✓ | 2D and 3D exist. In 1D, drips down each strand, such as icicles. |
| Puddles | Nature | | | ✓ | | Exists |
| Fire | Nature | | ✓ | ✓ | | 2D exists. In 1D, flickers up each strand. |
| Ripples | Nature | | | ✓ | ✓ | Ripples (2D) and Shockwave (3D) merged |
| Plasma | Nature | | | ✓ | ✓ | Plasma (2D) and Volumetric Noise (3D) merged |
| Lightning | Nature | | | ✓ | | Exists |
| Level Meter | Music | | ✓ | ✓ | | VU Bars (2D) exists. In 1D, fills along the wire with the music. |
| Spectrum Wash | Music | ✓ | | ✓ | | Exists |
| Beat Strobe | Music | ✓ | | ✓ | | Exists |
| Beat Sparkle | Music | ✓ | | | | New. Sparkle on the beat. |
| Explosion | Celebration | | | ✓ | ✓ | 2D exists |
| Fireworks | Celebration | | | ✓ | ✓ | 2D exists |

## Guiding principles

1. **Pure functions of time.** As in `docs/Effects.md`, so preview, scrubbing and baking
   stay instant and agree with each other.
2. **One effect, not one per dimension.** If two effects are the same idea, they're one
   effect with more than one dimension.
3. **Old projects keep their look.** Converting a project must not change what it bakes
   to, except where an effect has been deliberately improved.
4. **Plain words in the interface.** Say "Along the wire", not "1D", where the choice is
   made.

Each milestone below has success criteria. Don't start the next until they're met.

---

## Milestone 0 — Baseline

**Goal:** A known starting point.

**Status:** Done. Baked in the browser from a copy of the local instance. Baking twice
gave the same frames. FSEQ files contain a new UUID every time, so compare the SHA-256
of the decoded frames, not the files.

| Project | Frames | SHA-256 of the frames |
|---|---|---|
| Test | 138 | `56ec0e145cfddd6943c1fb25d3cde8cb73303d32d2ab6f1b3ac359d8d76709c8` |
| Audio | 200, all dark | `0aee8d72228379560b628f77e063cba2317cfd19ecc8a951c1342c47b79a3cca` |
| abc | 1, all dark | `31d302e23778cfdcb61f283f71b24247c56eb90a1d20b43bf88327388fe2102c` |
| Everything | 1,840 | `20a7703acc2b90e5942776cfe615403c0ad0d8f9e6a6ba8ac43b56553155f83f` |

All of them have 5,979 channels at 25 ms. Everything was made for this baseline. It has
one clip of each of the 23 effects, with the clip form's defaults, two seconds each,
on every light. Five more layers repeat them, staggered, on the Christmas Trees group
(per model, and as a group), a Reindeer submodel, the whole Reindeer and every light
again, using each blend mode. The Bluey audio runs underneath for the music effects.

### Tasks
1. Bake every local project, and keep the files to compare against later.

### Success criteria
- All checks pass: `cargo clippy`, `cargo test`, and `pnpm run check`, `lint`, `knip` and
  `test` in `web`.

---

## Milestone 1 — One list

**Goal:** Every existing effect in one list, with the new clip format.

**Status:** Done. The effects are described in `web/src/lib/effects.ts`. Projects are now
saved as version 2, and old ones are converted by `normalizeProject`. Every local project,
in its old format, bakes to the same frames as in Milestone 0.

- Rain is one effect, in 2D and 3D. Shockwave, Orbit and Volumetric Noise keep their own
  names until Milestone 2.
- VU Bars is now Level Meter, and Bars / Curtain Wipe is Bars. Moving Pattern is an option
  of Pattern.
- Twinkle, Beat Strobe and Spectrum Wash are still 2D only, until they're reworked.
- **Test Display** keeps using the server's test patterns. Its tests are played by the
  server on the real lights, and effects are drawn in the browser. Revisit this if the
  page should be able to show any effect.

### Tasks
1. Describe each existing effect once: name, group, dimensions and settings.
2. Add the new clip format, and convert old clips when a project is loaded.
3. Build the picker, and replace the clip form's tabs with it and the dimension buttons.
4. Move the compositor to the new format.
5. Decide whether the Test Display page uses the same list. It uses the server's test
   patterns today, in the same format as the old 1D clips.

### Success criteria
- Every local project loads, and bakes to exactly the same bytes as in Milestone 0.
- Every effect can be found by typing part of its name, and chosen from the keyboard.
- Saving a project writes only the new format.

---

## Milestone 2 — Merge the pairs

**Goal:** No effect exists twice under different names.

**Status:** Done. Shockwave is now Ripples in 3D, Orbit is Spiral in 3D, and Volumetric
Noise is Plasma in 3D. Clips with the old names, from before or after Milestone 1, are
renamed when loaded, and bake to the same frames as in Milestone 0.

Changing dimension keeps colours, palettes and speed, plus settings an effect marks as
`shared`, such as Spiral's arm count and Rain's density. Positions and sizes go back to
their defaults, since 2D measures them across the view and 3D in metres.

### Tasks
1. Merge Ripples and Shockwave, Plasma and Volumetric Noise, and Spiral and Orbit.
2. Convert clips that use the old names.

### Success criteria
- Old clips bake to the same bytes as before.
- Each merged effect can be switched between 2D and 3D, keeping its colours and speed.

---

## Milestone 3 — Effects for each light

**Goal:** The effects that don't depend on position.

**Status:** Done. The effects are in `web/src/lib/lightEffects.ts`.

- Effects can now leave a light **clear**, or partly clear, so the layers below show
  through. Twinkle, Sparkle and Strobe have a background that can be clear, and is by
  default. Fade can go from or to clear, to fade a layer in or out. Fading from a colour
  to clear is a straight crossfade with what's below, as xLights does.
- Randomness for each light comes from the clip's ID, the light and the time, so two
  clips of the same effect don't do the same thing.
- Twinkles last between half and all of their "Longest Twinkle", so they don't look even.
- Colour Wash goes round its palette, back from the last colour to the first, in every
  dimension.
- The old 2D Twinkle becomes the new one, in its colour and over its background. This
  is the deliberate change allowed by the principles: in the Milestone 0 Everything
  project, every frame that changed has a Twinkle playing, and no other frame changed.

The Tree was rebuilt over green with a Twinkle of red and blue, at a density of 0.16 and
the longest at 0.7 s. Compared with `coloured_house`, each light twinkles 0.31 times a
second (0.30 in xLights), and each twinkle lasts a median of 20 frames (21), through the
same crossfades. xLights' twinkles often start suddenly and fade out, where these fade in
and out evenly. A Twinkle twinkles each light about density ÷ (0.75 × longest) times a
second.

### Tasks
1. Add Twinkle, Sparkle, Strobe, Fade, Colour Wash and Random Colours.
2. Turn the 2D Twinkle into the new one.

### Success criteria
- The local trees can be rebuilt as a green Solid with a Twinkle layer above it, and
  look like the imported `coloured_house` sequence.

---

## Milestone 4 — Effects with a direction

**Goal:** Effects that run along the wire, across the view or through the space.

**Status:** Done. The new effects are in `web/src/lib/directionEffects.ts`.

- Stripes move one stripe a second, times the clip's Speed. Along the wire they can be
  mirrored from the middle; across the view they can be at an angle; through the space
  they go round an axis through the middle of the lights, and twist along it.
- Every light now knows which strand it's on. Rain along the wire drips down each strand
  by itself, and Level Meter can fill each strand rather than the whole wire. Which end
  of a strand is the top is worked out from where its ends are.
- Bars, Meteors and Rain have all three dimensions, and Fire has a 1D version. Their 2D
  versions draw exactly as before: the Test and Audio projects still bake the same.

The Drain Pipe was rebuilt with 1D Stripes of red, green, blue and white, 17 lights wide,
mirrored, at a clip Speed of 10.5/17. Compared with `coloured_house`, 97% of its
lights match frame by frame over 11 s, at the best offset in time (83% at Speed 1).
Around the Y axis, with one turn a metre, the same colours spiral up the pipe and turn
as a barber's pole. The Icicles drip with 1D Rain, each icicle on its own, from the top
down. In `coloured_house` the icicles twinkle white rather than drip; a white Twinkle
over clear, at a density of 0.21 with the longest at 0.3 s, matches them: 0.95
twinkles a light a second (0.92), a median of 9 frames each (9).

### Tasks
1. Add Stripes in 1D, 2D and 3D.
2. Add the missing dimensions of Bars, Meteors, Rain and Fire.
3. Add Level Meter in 1D.

### Success criteria
- The local Drain Pipe's barber's pole can be rebuilt with Stripes, both along the wire
  and around an axis in space.
- Icicles can drip with 1D Rain.

---

## Milestone 5 — Music

**Goal:** More effects that follow the audio.

**Status:** Done.

- Beat Sparkle: lights flick on and off in colours from a palette after each beat, fewer
  and fewer until they've died away. It runs on each light.
- Beat Strobe and Spectrum Wash also run on each light now, as every light does the same
  thing. Beat Strobe's background can be clear there.
- Music effects only see the beats inside their own clip. Before, a beat just before a
  clip started showed in its first frames. This is the only change to the Milestone 4
  bakes: 3 frames of the Everything project, where Beat Strobe clips start at frames 400
  and 720. Test and Audio still bake the same.

In the Bluey sequence, the sparkles come in four bursts of about a second, on the big
hits after a quiet moment, not on every beat. Our beat detection finds 40 beats in the
song, including those four, but they aren't the four strongest, so a setting for strong
beats only wouldn't pick them out. Like the xLights sequence, the bursts are placed by
hand: a short Beat Sparkle clip over each, on the nine models that sparkle, in Bluey's
colours with a density of 0.15. Each burst then starts, peaks and ends on the same frames
as in xLights, at about 10% of the lights at once. 1.5% of light-frames are lit over the
song (1.6% in xLights), and 89% of sparkles last one frame (85%).

### Tasks
1. Add Beat Sparkle.

### Success criteria
- The flashes on the beat in the local Bluey sequence can be recreated.

---

## Afterwards — Explosion and Fireworks in 3D

The table above lists both in 3D, but no milestone covered them.

- Explosion in 3D is a shell that grows from the middle of the lights, a size of them a
  second, and fades, like the ring in 2D. 3D Ripples is the old Shockwave, which is
  measured in metres from a point you set. That point is the origin of the layout by
  default, rather than the middle of the lights.
- Fireworks in 3D burst on one of the higher lights, one shell at a time, each in a
  colour from the palette. Their sparks fly out every way and fall, trailing.
- Most of the space around a house's lights is empty, so a burst at a random point in it
  shows on few lights. That's why bursts start on a light, and why the sparks are wider
  by default than in 2D. On the local house, with 50 sparks, they light patches of the
  matrix, pipe, shrub and trees in each burst. Baking 10 s of them over every light
  takes about 25 s.
- 3D Ripples starts from the middle of the lights by default, like Explosion. Its origin
  can still be set, and projects saved before keep theirs.
- Twinkle can come on faster than it fades: "Fading In" is how much of each twinkle is
  spent fading in, from 0 for at once to 1. Half is even, as before; the local xLights
  icicles are about 0.35.
- Beat Strobe and Spectrum Wash are only on each light now. Their 2D versions did the
  same to every light, and old clips of them load as on each light. Every local project
  still bakes the same.

---

## Not in this plan

- **Pictures and text**, as on the local Matrix. They need images to be uploaded and fonts
  to be chosen, which is a bigger job than any single effect.
- **Effects that depend on the previous frame**, such as Conway's Life. See
  `docs/Effects.md`.
