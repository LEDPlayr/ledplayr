# Lip Sync — Plan

## Background

In `coloured_house`, Santa sings "Ho, Ho, Ho, Merry Christmas Everybody" on the Matrix,
using xLights' Faces effect. xLights builds it from three things:

1. **A face:** a picture for each mouth shape. Santa's face is 10 shapes, each drawn with
   eyes open and eyes closed, so 20 PNGs.
2. **A timing track** with three rows:
   - the **phrase**, typed in and placed over the part of the song where it's sung
   - its **words**, spread across the phrase and then dragged to fit the singing
   - each word's **mouth shapes**, looked up in a pronouncing dictionary
3. **The effect,** which shows the picture for the shape at each moment, and blinks the
   eyes now and then.

Santa's track is 1 phrase, 6 words and 24 shapes:

```
Ho         etc O                    (3 times)
Merry      MBP E etc E
Christmas  etc AI etc MBP AI etc
Everybody  E FV etc E MBP AI etc E
```

The pictures plan already shows Santa singing by hand, with a clip for each mouth shape.
This plan adds the part xLights does for you: you type the words and fit them to the
song, and the mouth shapes follow.

## Mouth shapes

These are the 10 shapes from Papagayo, which xLights also uses:

| Shape | Sounds | Example |
|---|---|---|
| AI | Open vowels | **a**t, h**i**de |
| E | E vowels | **ea**t, **e**d |
| O | Rounded vowels | **o**at, c**ow** |
| U | U vowels | t**wo**, h**oo**d |
| WQ | W, and "oy" | **w**e, t**oy** |
| MBP | Lips together | **m**e, **b**e, **p**ea |
| FV | Teeth on lip | **f**ee, **v**ee |
| L | Tongue up | **l**ee |
| etc | Most other consonants | **c**at, **s**ea, **r**ead |
| rest | Not singing | between phrases |

### Words into shapes

A word is looked up in **CMUdict**, the Carnegie Mellon pronouncing dictionary. It gives
the sounds of 126,000 English words, such as MERRY → M EH R IY. Each of its 39 sounds
belongs to one of the shapes above, so MERRY becomes MBP E etc E. When two sounds next
to each other have the same shape, they become one shape: in CHRISTMAS, K R becomes a
single etc.

CMUdict is a data file, not a package. Its licence allows it to be shipped with credit.
xLights ships a copy, which is installed here. Only each word's shapes are kept, not its
sounds, which makes it 464 KB gzipped. It's served with the web interface and only
fetched when lyrics are edited, never when a sequence bakes or plays.

A word that isn't in the dictionary, such as "Chilli", is shown as unknown. You can give
it a sounds-like spelling, such as "chilly", and that's kept in the project. Until then,
its shapes are guessed from its letters.

### Timing

A phrase's words are spread evenly across it, as xLights does. You can then drag the
boundaries between words to fit the singing. A word's shapes are then spread across the
word: most consonants are short, one frame, and the vowels share what's left. This is
close to what xLights does. Dragging a word moves its shapes with it.

Between phrases the mouth is at rest.

Lining words up with the singing automatically would need speech recognition. That
needs large models and new packages, so it isn't in this plan. Fitting by hand, with the
waveform and the song playing, is how xLights does it too.

## The model

### Lyrics belong to the project

A project gets **lyrics tracks**, each shown as a lane on the timeline under the audio.
Each has a name, such as "Santa", and holds its phrases, words and shapes, timed in
frames. Several faces can sing the same track. A duet is two tracks.

```ts
interface LyricsTrack {
  id: string;
  name: string;
  phrases: Phrase[];
  /** Sounds-like spellings for words the dictionary doesn't know: "chilli" → "chilly" */
  spellings: Record<string, string>;
}
interface Phrase { id: string; start_frame: number; length_frames: number; text: string; words: Word[] }
interface Word   { start_frame: number; length_frames: number; text: string; shapes: ShapeSpan[] }
interface ShapeSpan { start_frame: number; length_frames: number; shape: MouthShape }
```

The shapes are kept, not worked out again each time, so a bake never needs the
dictionary. If you change a word's text, its shapes are worked out again.

Because lyrics live in the project, they sync with it. Nothing new is needed on the Sync
page.

### A face is a picture

A face is a picture with a frame for each shape. To make one, you upload several images
at once, and each frame keeps its image's name. The shape is found from the name, so
xLights faces work as they are: `Santa05_ai_eo.png` is AI with eyes open, and
`Santa05_ai_ec.png` is AI with eyes closed. Any name with a shape in it, such as
`mbp.png`, works.

This means faces are kept, listed, synced and shown in the same way as other pictures,
and a project that uses a face already "needs" it on the Sync page.

### The Face effect

A new 2D effect. It draws like the picture effect, with the same fitting and Straight on
camera, so a face on the Matrix lands on its lights exactly. Its settings:

- **Face:** a picture with shape names.
- **Lyrics:** which lyrics track to follow.
- **Eyes:** open, closed, or blinking. Blinking closes the eyes for a moment every few
  seconds. It's worked out from the clip and the time, not chosen at random, so every
  bake is the same.

A face missing a shape uses the nearest one: rest for etc, for example, or the face with
eyes open when there's no eyes-closed picture.

## Importing from xLights

An xLights sequence (`.xsq`) keeps its timing tracks inside it, as Santa's is in
`coloured_house.xsq`. xLights can also export one track as a `.xtiming` file. Both can be
imported into a project's lyrics, keeping their timing and shapes as they are. Then a
song that's already been fitted in xLights doesn't have to be fitted again.

## Guiding principles

- **Bakes don't need the dictionary,** or anything else that's only for editing.
- **Same as xLights where it's cheap:** the same 10 shapes, the same face file names and
  the same three rows. Anyone who has used the Faces effect should recognise it.
- **Nothing new to install,** on the server or in the web interface.
- **Works on a phone,** like the rest of the timeline, even if fitting words is easier
  on a bigger screen.

---

## Milestone 1 — Words into shapes

**Goal:** Given a phrase, the time it's sung over and the dictionary, work out its words
and shapes.

**Status:** Done, in `web/src/lib/lipSync.ts`. Santa's phrase gives xLights' 24 shapes in
the same order, each within two frames of its timing. The dictionary in
`web/static/cmudict` keeps each word's shapes rather than its sounds, which brings it from
796 KB to 464 KB gzipped, under the pre-commit limit, without leaving out any words.
`web/scripts/build-cmudict.py` builds it, and has to be run again if the shapes change. "Bluey" turned out to be in CMUdict, so "Chilli" is the unknown word in the
tests. Nothing fetches the dictionary yet: milestone 2 will, when lyrics are edited.

1. Add CMUdict to the web interface's static files, gzipped, with its licence. Load it
   when it's first needed, and unpack it with the browser's own `DecompressionStream`.
2. Write the table from the dictionary's 39 sounds to the 10 shapes.
3. Split a phrase into words, ignoring punctuation, and spread the words evenly across it.
4. Look up each word and merge neighbouring sounds with the same shape. Use the
   project's spellings first, and guess from the letters for unknown words.
5. Spread each word's shapes across it.

**Success criteria:**

- "Ho, Ho, Ho, Merry Christmas Everybody", using Santa's word timings from
  `coloured_house`, gives the same 24 shapes in the same order as xLights.
- Their timings are within two frames of xLights'.
- "Chilli" is reported as unknown, and "chilly" gives it shapes.
- The dictionary isn't fetched until lyrics are edited.

## Milestone 2 — Lyrics on the timeline

**Goal:** Type and fit the words of a song in the sequence editor.

**Status:** Done. Lyrics lanes sit under the audio, with a phrase strip, a word strip and a
shape strip. Phrases are added at the playhead in a dialog, and dragged or resized on the
timeline. Resizing one spreads its words evenly again. Clicking a word shows its shapes
and takes a spelling. Unknown words are underlined. Importing `coloured_house.xsq` gives
Santa's track exactly. Typing the phrase and dragging the word boundaries to Santa's
timings gives the same 24 shapes. Both were checked in the browser, along with saving,
reopening and dragging with a finger. The importer reads the XML itself, because there's
no DOM in the tests and no package to add. Phrases have an `id`, so they can be dragged
and edited.

1. Add `lyrics` to projects, with loading for older projects that don't have it.
2. Show each lyrics track as a lane under the audio, with phrases, words and shapes in
   three rows.
3. Add a phrase by choosing a span of the timeline and typing its words. Edit its text,
   move it, and change its length.
4. Drag the boundary between two words. Their shapes follow.
5. Show unknown words, and let you give a spelling.
6. Import a timing track from an `.xsq` or `.xtiming` file.

**Success criteria:**

- Importing `coloured_house.xsq` gives a "Santa" track with 1 phrase, 6 words and the
  same 24 shapes, at the same times.
- Typing the same phrase over the same span, and dragging the words to Santa's word
  timings, gives the shapes from milestone 1.
- Lyrics are saved with the project, and a project from before this plan still opens.
- Words can be dragged with a finger on a phone.

## Milestone 3 — Faces

**Goal:** Upload a face, and see which shapes it has.

**Status:** Done. Choosing several images on the Pictures page offers to put them
together as one picture, a frame each, named after what their names share. It's ticked
when any image is named for a mouth shape. Each frame keeps its image's name in
`frame_names`, and the images are kept together, uncompressed, in a zip as the original,
so converting again and downloading the original still work. `web/src/lib/faces.ts` finds
the shapes and eyes from the names. Santa's 20 images make a face with every shape, eyes
open and closed. Four of them make one that lists the six it's missing. One image or a GIF
is unchanged. All of this was checked in the browser.

1. Let one picture be made from several images, each frame keeping its image's name.
2. Find the shape, and eyes open or closed, from each frame's name.
3. On the Pictures page, show a face's shapes by name, and the ones it's missing.

**Success criteria:**

- Uploading the 20 images in `DownloadedFaces/Santa05` makes one picture that's
  recognised as a face with all 10 shapes, eyes open and closed.
- A face with only some shapes says which are missing.
- A picture made from one image, or from a GIF, is unchanged.

## Milestone 4 — The Face effect

**Goal:** Santa sings by himself.

**Status:** Done, apart from the real Matrix. The Face effect is in the Pictures group,
in `web/src/lib/faceEffect.ts`, and draws with the picture effect's `drawFrame`. Santa's
face with the imported track, eyes open, was baked and checked against `coloured_house`
from frame 110 to 210. xLights shows six different pictures there and so does the bake,
changing on exactly the same frames. The lights themselves aren't byte for byte the same:
about one in ten differ, mostly at the face's edges, because xLights shrinks the 88×103
image to the Matrix differently from the picture effect's averaging. Both fit and stretch
look the same as xLights'. Blinking closes the eyes for 150 ms at a time worked out from
the clip's id, once in every 4 s. Two bakes of it had the same frames, and it blinked at
frames 186 to 188. The Sync page lists the face's picture as needed, as it does any
effect's `picture`.

1. Add the Face effect, drawing the frame for the current shape in the chosen lyrics
   track, with the picture effect's fitting and cameras.
2. Add the eyes setting, with blinking worked out from the clip and the time.
3. Fall back to the nearest shape when a face is missing one.

**Success criteria:**

- Santa's face from `DownloadedFaces/Santa05` with the imported "Santa" track, eyes
  open, bakes to the same Matrix frames as the `coloured_house` sequence from 5.5 to
  10.55 seconds, apart from frames where xLights blinked.
- Two bakes of a blinking face are identical.
- A project using a face lists the face's picture as needed on the Sync page.
- Santa singing plays on the real Matrix.

## Not in this plan

- **Lining words up automatically** with speech recognition. It would need large models
  and new packages.
- **Faces drawn from a model's lights,** as xLights' "node ranges" faces do, where named
  groups of lights are the eyes and each mouth. Only picture faces are in this plan.
- **Other languages.** CMUdict is English. A word in another language can be given a
  sounds-like English spelling.
- **Exporting lyrics back to xLights.**
