# Sequences

A sequence is what the lights do, frame by frame, with its audio. Sequences are made in
the sequence editor and baked, then put in playlists, and the playlists are put on
schedules.

## The sequence editor

The Sequence Editor page lists your projects. A project is a sequence that's still being
made. Give a new one a name and a frame rate, such as 20 or 40 frames a second, and
open it.

A project that needs baking has a 🔥 sign on its card, beside Duplicate and Delete: it's
never been baked, it's changed since it was, or the layout has. Hover over the sign to
see which, and click it to bake the project as it was last saved, without opening it.

**Duplicate** copies a project under a new name, to start another from it. The copy
bakes to a sequence of its own name, so it doesn't replace the original's.

The timeline has a lane for each **layer**, and a layer holds **clips**: an effect
running for a while. Each layer is aimed at one thing:

- **Everything:** every light in the show.
- **Model** or **Submodel:** one model, or part of one.
- **Group:** several models. An effect can run across the whole group as one, so a wave
  moves from one model to the next, or on each member separately.

Layers are drawn in the order they're listed, so each covers the ones above it. How it covers them is its **blend**: Normal, Screen, Lighten, Darken, Multiply or
Add. Its **opacity** lets the layers below show through. Clips on the same layer can't
overlap.

The bar at the top plays the project, changes its frame rate, and saves, bakes or pops
out the preview. **Save** keeps the project. It isn't played anywhere until it's baked.

The preview shows the sequence on the layout, with the mesh if there is one. Look from
any camera chosen in **Camera**. **Pop out** opens it in its own window, such as on
another screen. If the editor closes, the pop-out says so; opening the project in the
editor again picks it back up. On a big enough screen the editor fills the window: drag the bar under
the preview to give it more or less of it, and it stays that size.

The timeline scrolls by itself, keeping the ruler and the layers' names in view. The
wheel scrolls up and down, Shift and the wheel from side to side, and dragging with the
middle button moves it about. So does the **Pan** tool, with any button: nothing is
changed or selected with it, so it's handy on a touch screen. **Select** goes back to
editing. Its toolbar edits clips, and sets the zoom, **Snap**, and
whether the ruler counts in frames or seconds. Snap and the ruler stay as they were last
left, in that browser.

### Editing clips

Add a clip with the **+** on its layer. Click a clip to select it, and Shift-click or
Ctrl-click to select more, on any layers. Or drag a box over them from an empty part of
the timeline: it selects every clip it touches. Hold Shift to add them to what's already
selected, or Ctrl to select the ones that weren't and not the ones that were.
Double-click a clip, or press Enter, to change it.

Drag a clip to move it, or drag either end to make it longer or shorter. Selected clips
move together, and dragging the end of one moves the same end of them all. They go as
far as they all can, and stop when one meets another clip or the start.

**Start here** starts each selected clip at the playhead, and **End here** ends each one
there, changing how long it is. A clip is left as it was if the playhead is past its
other end, or if it would overlap another clip, and the editor says how many were.

Drag a clip up or down to move it to another layer. Hold Ctrl as you let go, or Option
on a Mac, to drop a copy and leave the clips where they were. An outline shows where
they'll go, in red if they won't fit, and then nothing moves. Dragging anything near an edge of the timeline scrolls it, to take
it further than can be seen.

When clips are selected, the timeline's toolbar can **Edit**, **Copy**, **Duplicate**
or **Delete** them. **Paste** puts copied clips at the playhead, with the top one on the
layer you last clicked. Click an empty part of a layer to move the playhead there and
pick that layer. Clips stay where they were relative to each other, on the layers below
if they came from more than one. Nothing is pasted if a clip would overlap another, or if
there aren't enough layers. Duplicate puts the copies straight after the clips.

**Duplicate layer**, in a layer's ⚙ menu, puts a copy of it and its clips straight below
it.

Copied clips can be pasted into another project, even in another tab, and keep their
timing if its frame rate is different.

**Undo** and **Redo** step back and forward through every change since the project was
opened. The page says when there are changes that aren't saved, and asks before leaving
it.

### Transitions

A clip can come in and go out gradually, showing the layers below as it does. Choose
them under **Transitions** when changing a clip, with how many seconds each takes:

- **Fade:** every light at once.
- **Wipe:** upwards, downwards, to the left or to the right, as the house is seen from the
  front.
- **Middle:** out from the middle, or in to it.
- **Dissolve:** a light at a time, in a random order.

A wipe, the middle or a dissolve can have a **soft edge**, so lights fade as the edge
passes rather than coming on at once. Going out, the lights go in the same order, so a
wipe upwards leaves from the bottom. A transition runs across all of the layer's lights
together: a wipe upwards on a layer for everything goes up the whole house. The ends of a
clip with transitions are shaded on the timeline.

| Key | Does |
| --- | --- |
| Space | Play or pause |
| V | The Select tool |
| H | The Pan tool |
| M | Add a marker at the playhead |
| Ctrl+Z | Undo |
| Ctrl+Shift+Z or Ctrl+Y | Redo |
| Ctrl+S | Save |
| Ctrl+C | Copy the selected clips |
| Ctrl+V | Paste |
| Ctrl+D | Duplicate the selected clips |
| [ | Start the selected clips at the playhead |
| ] | End the selected clips at the playhead |
| Delete or Backspace | Delete the selected clips |
| Enter | Change the selected clip or phrase |
| Escape | Select nothing |

On a Mac, use Cmd instead of Ctrl.

## Effects

Choose an effect by name, or type to search. Each runs in one or more ways:

| Shown as | Runs | |
|---|---|---|
| any | On each light by itself | Every light does its own thing, wherever it is |
| 1D | Along the wire | By each light's place in the data order |
| 2D | Across the view | By where each light is in a picture of the lights |
| 3D | Through the space | By where each light really is, in metres |

A 2D effect is seen **Top-down**, **Straight on**, which looks at the lights from in
front of the flat surface they're closest to, or through a camera. Straight on puts a
picture on a matrix exactly, one pixel to a light.

| Group | Effects |
|---|---|
| Basic | Solid, Twinkle, Sparkle, Strobe, Fade, Random Colours, Colour Wash |
| Movement | Chase, Pattern, Stripes, Bars, Meteors, Spiral |
| Nature | Rain, Puddles, Fire, Ripples, Plasma, Lightning |
| Music | Level Meter, Spectrum Wash, Beat Strobe, Beat Sparkle |
| Celebration | Explosion, Fireworks |
| Pictures | Picture, Face |

Every clip also has a **Speed**, which runs the whole clip faster or slower. Effects
that look random, such as Twinkle, are the same every time the clip is played or baked,
but different from clip to clip.

The Music effects follow the project's audio: its loudness, its bass, middle and
treble, and its beats.

Some effects use a **palette**: colours along a gradient, shown above them. Slide a
colour to move it along. It stops at the colours either side, and two in the same place
make a hard edge between them. The arrows swap a colour with the one before or after,
and **Space evenly** spreads them out. **Add stop** puts a colour in the widest gap, in
the colour the gradient already is there.

### Imported sequences

A clip can also be an imported sequence, rather than an effect. It shows what that
sequence did to the layer's lights, starting from any point in it. This is how a show
brought over from xLights carries on being used.

## Audio

Audio goes on the audio lane, as clips. Each clip is part of an audio file, starting
from any point in it, so a long track can be cut down, or several put one after
another. They can't overlap.

The Audio page keeps the audio files: MP3, WAV or FLAC. Each shows its waveform, how long
it is, and the sequences and projects that play it, and plays in the browser. Renaming a
file renames it wherever it's played. Deleting one that's played warns what will be
missing its sound first, and then deletes it anyway if asked. An uploaded file with the
name of one that's already there replaces it, and whatever played the old one plays the
new one.

Baking mixes each project's audio lane down into a file of its own, listed separately,
which baking again replaces.

## Pictures

The Pictures page keeps pictures, GIFs and videos for the Picture and Face effects.
Each is converted when it's uploaded, into frames no bigger than its **Largest side**,
256 pixels unless you choose otherwise. That's far more than most props need. Videos are
taken at up to 25 frames a second, and long ones are made smaller to fit. The original
is kept, so a picture can be converted again at another size without uploading it
again.

Each picture says which projects show it. Deleting one that's shown warns which projects
will show nothing where it was, and then deletes it anyway if asked.

The Picture effect's settings say how it's drawn:

- **Shape:** fit, so all of it shows; fill, so it covers every light; or stretch.
- **At the end** of a GIF or video: start again, stay on the last frame, or show what's
  below.
- **Move** and **Scroll** move it across the lights, and **Repeat side by side** fills
  the gaps as it scrolls.

## Lip sync

A face sings the words of a song, as in xLights.

### Lyrics

**Add lyrics** adds a lyrics lane under the audio. Add a phrase where it's sung, and type
its words. The words are spread evenly across the phrase, and each word's mouth shapes
across the word. Then drag the boundaries between the words to fit the singing, with the
song playing. Its shapes follow.

Click a phrase to select it, and double-click it, or press Enter, to change its words.
Phrases are selected along with clips, by Shift-clicking or with a box, and are copied,
pasted, duplicated and deleted with them. Pasted phrases go on the lyrics track you last
clicked, at the playhead, and their words are sung the same way as where they came from.

The mouth shapes are the ten xLights uses: AI, E, O, U, WQ, MBP, FV, L, etc and rest.
They're looked up in a pronouncing dictionary. A word that isn't in it is underlined:
click it and give it a **Sounds like** spelling, such as "chilly" for "chilli".

**Import lyrics** reads the timing tracks from an xLights sequence (`.xsq`) or timing
file (`.xtiming`), with their shapes as they were.

### Faces

A face is a picture with a frame for each mouth shape. On the Pictures page, upload all
of its images at once, and they're put together as one picture. The shape comes from
each image's name, so any name with a shape in it works, such as `mbp.png`, and so do
xLights' faces, such as `Santa05_ai_eo.png`: AI with eyes open. The Pictures page shows
which shapes a face has, and which it's missing. A missing shape uses the closest one
it has.

The Face effect shows a face singing a lyrics track. Its **Eyes** are open, closed, or
blinking, which closes them for a moment every few seconds.

## Baking

**Bake** turns a project into a sequence the player can play, with its audio mixed down
into one file. **Bake and play** also plays it once on the real lights. Baking happens in
the browser, so a big show bakes faster on a faster computer, and keep the page open
until it's finished.

### Chapters

Markers split a project into chapters, so a show can play an intro once and then loop a
part of it until the schedule ends. Add one at the playhead with the **+** next to
**Markers**, under the ruler, or with M. A marker starts a chapter, which runs until the
next marker, or the end. Anything before the first marker is the intro, and plays once.

Drag a marker to move it, click it to go to it, and double-click it to name it, choose
whether its chapter plays once, several times in a row, or repeats until the schedule
ends, or delete it. A chapter that repeats shows ↻, and one that plays several times
shows how many, such as ×3. If its last frame doesn't look like its first, it may jump
each time it goes round, and it shows a warning.

A project with markers bakes each chapter as a sequence too, named after the project and
the chapter, such as "Start - Loop", with its own part of the audio. The chapters go in a
playlist named after the project, in order, each playing as its marker says. If there's already a playlist with that name, it's left alone, and the new one has
a number after its name. The whole project is still baked as one sequence, for trying it
out with **Bake and play**.

Baking again updates the same playlist, so the schedules that play it still do. Its
sequences are the project's chapters, so they're changed in the editor, not on the
Playlists page. Its name, description and how often it plays are its own, and baking
leaves them alone. The sequences of chapters that have gone are deleted, unless another
playlist plays them. Without any markers, the playlist plays the whole project.

**Detach**, on the Playlists page, makes it an ordinary playlist, which baking leaves
alone. The next bake makes a new playlist. Deleting the project detaches its playlist
too.

### Out of date

A sequence is baked for the layout as it is. If a model is moved, or its lights,
submodels or groups change afterwards, the Sequences page lists the sequences that are
out of date. **Bake them all again** bakes
each from its project, and a chapter's sequence with the rest of its project. If the layout is saved while a bake is running, the bake stops,
and says so: bake it again.

## Uploading sequences

Sequences from elsewhere can be uploaded on the Sequences page, as `.fseq` files.
LEDPlayr plays FSEQ version 2, compressed with zstd and not sparse, which is what xLights
makes by default. A sequence that's uploaded has no channel map of its own, so it's read
with the channels of a show imported from xLights. That means uploading only works once
the layout has been imported, and only for sequences made for that same xLights layout.
For anything else, import the show again, so the sequence is converted with it. See
[Moving from xLights](FromXLights.md).

A sequence that's playing can't be replaced.

## Playlists

A playlist is sequences played one after another. Each is either:

- **One shot:** played once, then on to the next.
- **Several times:** played a number of times in a row, then on to the next.
- **Repeating:** played over and over until the playlist is stopped. Nothing after it in
  the playlist ever plays, and the page shows that.

The playlist itself either plays until it's stopped, or a number of times. Sequences can
be turned off without taking them out.

A playlist baked from a project's chapters is marked with the project's name: see
[Chapters](#chapters).

## Schedules

A schedule plays a playlist between two times of day, on chosen days of the week, between
two dates. At its end time the show stops, even part way through a sequence. The end
time must be after the start on the same day: a schedule can't run past midnight. To
play from 17:00 to 01:00, use two schedules.

A playlist plays once in each showing, then the lights stay dark until the next one,
unless the playlist is set to repeat. To fill the whole time, make it repeat.

When schedules overlap, the one that started first plays, or the first by name if they
start together. Times are on the clock of the
computer LEDPlayr runs on, so check its time zone on the Settings page.

The scheduler checks for a show every 10 seconds, and follows the schedules from when
LEDPlayr starts, unless `auto_start` is turned off. The Dashboard shows what's playing,
what's next, and anything that needs attention. **Start the scheduler** on the Test Lights
page starts it again after a sequence or test is played by hand.
