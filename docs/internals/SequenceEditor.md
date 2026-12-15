# The sequence editor

The sequence editor runs entirely in the browser. It draws every effect, plays the
preview, and bakes. The server stores projects and receives finished frames.

## Projects

A project is a JSON document, kept in `storage/projects/`. Its types are in
`web/src/lib/sequenceProject.ts`.

```ts
interface SequenceProject {
  version: number;          // PROJECT_VERSION, 3
  name: string;
  step_time_ms: number;     // 1000 / frames a second
  duration_frames: number;
  audio_clips: AudioClip[];
  lyrics: LyricsTrack[];    // see Lip sync
  layers: Layer[];
}

interface Layer {
  id: string;
  target:
    | { type: "all" }
    | { type: "model"; model_id: string }
    | { type: "group"; group_id: string; projection_mode?: "per_model" | "group" }
    | { type: "submodel"; model_id: string; submodel_id: string };
  blend_mode: "normal" | "screen" | "darken" | "lighten" | "multiply" | "add";
  opacity: number;          // 0 to 100
  clips: Clip[];            // never overlapping
}

interface Clip {
  id: string;
  start_frame: number;
  length_frames: number;
  speed: number;
  transition_in?: Transition;   // see Compositing
  transition_out?: Transition;
  effect:
    | { kind: "effect"; effect: string; dimension: Dimension; params: object;
        projection_scene: string | null; straight_on?: boolean }
    | { kind: "imported"; sequence: string; offset_ms: number };
}
```

Everything is in frames, so a clip always starts and ends on a frame. Targets refer to
models, submodels and groups by ID. `normalizeProject` reads a project into this shape
when it's loaded, and is the only place that has to know about earlier versions.

## Editing

The editor page is put together from parts in `web/src/lib`, each with its own tests:

- `EditorDocument`: the project, its history, loading and saving
- `Transport`: playing, the playhead, and the audio kept in time with it
- `EditorSelection`: what's selected, where pasted things go, and the clipboard
- `ProjectPreview`: what the preview draws, shared with the pop-out
- `PopoutLink`: the editor's side of the pop-out preview, and `EditorLink` the pop-out's
- `PreviewSize`: the height the preview's given when the editor fills the window
- `TimelinePointer`: what the pointer does on the timeline, such as dragging and
  resizing clips, drawing a box to select, and panning

The page changes the project in place: it's a deep `$state`, and the timeline
and the clip forms bind to it. Undo works from copies of it instead. `SnapshotHistory`
(`web/src/lib/history.svelte.ts`) is given a snapshot whenever the project changes, by
an effect that reads the whole of it, so nothing that changes it is missed. It keeps the
ones that differ. Snapshots under half a second apart are one step, so a slider or a
typed name is one undo. While a clip is dragged or resized, the timeline sets `busy`, and
nothing is recorded until it's let go. Actions such as pasting record their change
straight away, as a step of its own. Undo puts a copy of the step back as the project.

`History` underneath keeps the steps and which one was saved. The layout editor uses it
too, with layouts that are never changed in place. A save marks the step that was sent,
so changes made while it's saving still show as unsaved.

Copying, pasting, duplicating and deleting clips are in `web/src/lib/clipEdit.ts`. Copied
clips are kept in `localStorage`, as a `ClipBoard`, with their starts relative to the
earliest and their layers relative to the top one. It's shared by every tab, so clips go
between projects, and has the frame length so they keep their timing at another rate.
The system clipboard would need HTTPS. A paste either fits every clip or changes nothing.
Lyrics phrases go with them, through `web/src/lib/phraseEdit.ts`, on lyrics tracks
counted from the top one copied, with the sounds-like spellings of their words. A
track's own spellings win over pasted ones.

Dragging a single clip along its layer moves it as it goes, stopping at its neighbours.
Dragged to another layer, copied, or with other selected clips, it stays put until it's
let go. `shiftClips` works out where they'd go, and the timeline draws outlines there.
Moved clips keep their ids.

## Compositing

`composite` (`sequenceCompositor.ts`) draws one frame: a colour for every light in the
show, in layout order. It starts with every light off, and goes through the layers in
order. For each layer with a clip on that frame, it draws the clip over the lights the
layer's target covers, blends each with what's there, and mixes by the opacity. Lights a
layer doesn't cover are left as they were, so a submodel's layer over its model's leaves
the rest of the model alone.

A group with `projection_mode: "group"` is drawn once across all its members' lights
together, so an effect runs from one to the next. Otherwise each member gets its own.

A clip's `transition_in` and `transition_out` (`web/src/lib/transitions.ts`) are masks
over its first and last frames. `transitionAlphas` gives each light how much of the clip
shows, from 0 to 1, and `composite` multiplies the opacity by it. Each kind puts the
lights in an order from 0 to 1, and an edge passes along it as the transition goes:
a wipe by where they are seen straight on, the middle by how far they are from it, and a
dissolve by a hash of the clip's id and the light's number. A transition runs across all
of a layer's lights together, whatever its projection, so a wipe goes up the house rather
than up each model. Where the lights are is worked out once for each layout and target.
On the transition in's last frame the clip shows fully, and on the transition out's first
frame it still does. Their lengths are in frames, and change with the frame rate.

The preview and the bake both call `composite`. There's no other way of drawing a frame.

## Effects

Effects are listed in `effects.ts`. Each has an ID, a name, a group, and a variant for
each dimension it supports:

| Dimension | Shown as | The lights are |
|---|---|---|
| `any` | Each light | Just lights, in no particular arrangement |
| `1d` | Along the wire | In data order, and on strands |
| `2d` | Across the view | At 0 to 1 across and up a picture of them |
| `3d` | Through the space | At their real positions, in metres |

A variant has its default settings, the settings the form shows, and `draw`, which
returns a colour for each light. Settings listed in `shared` are kept when the dimension
changes. The form is built from the settings list, so a new setting needs no form code.

`draw` gets the time since the clip started, at the clip's speed, the clip's progress,
the audio's envelope, the lyrics, and a seed. The clip's **Speed** is the only speed:
effects don't have one of their own unless it means something else, such as how fast a
meteor travels compared with how often they appear.

### Every frame stands alone

An effect is a pure function of the time. It never keeps anything from the frame before.
So any frame can be drawn by itself: the preview can jump anywhere, the bake can draw the
frames in any order, and the preview always matches the bake.

Effects that look random are seeded from `hashString(clip.id)`, with `mulberry32` from
`rng.ts`, so they're the same on every reload and every bake, and different in each
clip. Particles, such as meteors and fireworks, are each described by when they start
and a path in closed form (`particles.ts`), so where one is at any time is worked out
directly rather than by simulating it.

`repeats.ts` knows how long each effect takes to come back to where it started, so
**Make the length loop** can set a clip to a length that loops perfectly.

### Projection

A 2D effect needs each light's place in a picture. `projection.ts` works it out in one
of three ways:

- **Top-down:** looking straight down, so `x` and `z` across and up.
- **Through a camera:** a saved scene's perspective, so the effect looks right from
  where the camera is, such as the street.
- **Straight on:** looking at the flat surface the lights are closest to, square on, with
  up kept up. For a matrix that puts each light on its own pixel, whichever way the
  matrix faces, which is why it's the default for pictures.

### Patterns

Some effects use the server's gradients, such as Rainbow or Viridis, which it has from
the `colorgrad` crate. `loadProjectPatterns` fetches each one a project needs, at each
length it's used at, before drawing, so drawing never waits for the server.

## Audio

A project has one audio lane of clips, each part of a file. They can't overlap, so there
is never more than one playing.

- **Decoding:** `audioDecode.ts` decodes each file once, to mono, and everything else
  shares it.
- **The envelope:** `audioEnvelope.ts` works out, for every frame, how loud the bass,
  middle and treble are, from 0 to 1, and whether there's a beat. The bands are band-pass
  filters with an RMS over each frame's samples, and a beat is a rise in energy well above
  the average rise around it. The Music effects read the envelope, so they don't analyse
  audio themselves, and it's worked out once, not every frame. The editor and the pop-out
  each keep theirs in their `ProjectPreview`, with `loadAudioEnvelope`
  (`previewLoaders.svelte.ts`). It's worked out
  again when the audio clips or frame rate change, and only the latest run's result is
  kept, so a slow analysis of an old trim can't replace a newer one.
- **Mixing down:** the player plays one audio file per sequence, so baking renders every
  clip into one WAV for the whole sequence, with silence between clips
  (`audioMixdown.ts`). It's uploaded as `<project>.mixdown.wav`, so baking again replaces
  it.

## Imported clips

An imported clip shows frames of another sequence. `GET /api/sequence/{file}/frames`
returns them with every light of every model in layout order, the same as a composed
frame, whatever channel map the sequence has. Lights it has no data for are off. So the
compositor can treat an imported clip like any other: the colour of each light at that
frame.

Frames are fetched 500 at a time, compressed with gzip, and kept in the browser by the
sequence and the layout revision they were fetched for (`importedFrames.ts`).

## Baking

`bakeProject` (`bake.ts`):

1. Fetches everything drawing needs: patterns, imported frames and pictures.
2. Mixes the audio down and uploads it.
3. Composes every frame, turning colours into each light's channels. Lights with one
   channel get the brightest of red, green and blue. It gives the page a moment every
   50 ms, so it can show progress.
4. Sends every frame's channels to `POST /api/sequence/{file}/bake`, with the frame
   time, the audio, the project's name and the layout revision it was composed for.
5. With markers, sends each chapter's frames the same way, cut from the whole project's,
   so a clip across a marker looks the same in both. Each has its own part of the
   mixdown, cut from the same samples.
6. Sends the chapters' sequences to `PUT /api/project/{name}/playlist`.

The server refuses with 409 if the layout's revision has changed since, as the frames
are laid out for the old one. Otherwise it saves the frames to a file in storage as they
arrive, up to 1 GB, and checks they're whole frames of the layout's channels. It writes
the FSEQ from that file one block at a time, compressed with zstd, filling in the
blocks' sizes at the end, so a long show is never in memory whole. Then it saves the
packed channel map, and records the project, the project's fingerprint and the
layout's. See [The layout model](Layout.md).

### Which projects need baking

The project's fingerprint, from `projectFingerprint.ts`, is a hash of everything in it
that's baked: not its name, the format's version, or the duration the list of projects
shows. The editor saves it in the project, and bakes with it, which may be before the
project is saved. `GET /api/projects` compares the project's with its sequence's,
`<name>.fseq`, and the layout's with the sequence's, to say whether it needs baking:

| `needs_baking` | When |
|---|---|
| `never_baked` | There's no sequence baked from it |
| `changed` | Its fingerprint isn't the sequence's |
| `layout_changed` | The layout's fingerprint isn't the sequence's |

A project or a sequence from before fingerprints were kept hasn't got one, so it isn't
said to have changed until it's been saved and baked again.

Baking in the browser means the server never needs to understand an effect, and the
bake is exactly what the preview showed. It also means a long show bakes at the speed
of the browser's computer, not the player's.

`rebake.ts` bakes out-of-date sequences again from their projects, one after another,
for **Bake them all again** on the Sequences page. A chapter's sequence bakes its whole
project, and the others baked with it are skipped.

### Chapters and their playlist

Markers are saved in the project as `markers`, each with a frame, a name and whether its
chapter repeats. `chapters.ts` turns them into chapters, with the part before the first
marker as the intro. The editor checks each chapter's first and last frames, composed as
for the preview, and warns of a repeating one whose end doesn't lead back into its start.

A playlist's `source_project` links it to the project it was baked from. The project's
playlist endpoint, in one transaction, makes the playlist if there isn't one, with a
number after the project's name if a playlist has it already, and replaces its entries.
It leaves the name, description, `repeat` and `loop_count` alone. Sequences that were in
it and aren't now are deleted, if they were baked from the project, no playlist plays
them and they aren't playing. The whole project's sequence never is.

Saving a linked playlist keeps the entries it has, whatever's sent.
`POST /api/playlist/{name}/detach` clears the link, and deleting the project clears its
links. Syncing sends playlists without their links, so the copies are ordinary.

## The preview

The preview draws the layout with Three.js, and colours each light from `composite`.
While playing, the playhead moves on by the time since the last animation frame, and the
audio element follows it. The audio is only moved when it's more than 0.75 s out, as
seeking it on every frame is worse to listen to than a little drift.

The pop-out preview is the same view in its own window. Both draw with a
`ProjectPreview` (`projectPreview.svelte.ts`), which loads the layout, 3D models and
camera views, keeps the audio envelope, and gives the colours of each light, so a change
to how the preview draws is made once. The editor and the pop-out talk over
`BroadcastChannel`s named for the project: one for the playhead, and one for everything
else, such as changes to the project, saved or not, through `PopoutLink` and
`EditorLink`. Each says it's there
every second, so the other knows when it's gone, even if its window crashed: the editor
shows its own preview again, and the pop-out says the editor isn't open, until an editor
for the project opens and finds it.

`ProjectPreview` fetches what a project shows before drawing it, with `loadPreviewData`
(`previewLoaders.svelte.ts`): its patterns, the frames of its imported clips, and its
pictures. Each is fetched again only when what it needs changes. For an imported clip,
that's its sequence, offset, speed and length, not where it starts, so dragging clips
about fetches nothing.
