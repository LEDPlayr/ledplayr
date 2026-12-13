# Lip sync

A face sings by showing a picture for each mouth shape, in time with the words. This
works the way xLights' Faces effect does, and reads xLights' files, so a song already
fitted in xLights doesn't need fitting again. It's made of three parts:

1. **Lyrics,** in the project: phrases, their words, and each word's mouth shapes.
2. **A face:** a picture with a frame for each shape.
3. **The Face effect,** which shows the frame for the shape at each moment.

## Mouth shapes

The shapes are Papagayo's ten, which xLights uses too:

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

## Words into shapes

`web/src/lib/lipSync.ts` does this, with no other packages.

A word is looked up in CMUdict, the Carnegie Mellon pronouncing dictionary, which gives
the sounds of about 126,000 English words: MERRY is M EH R IY. Each of its 39 sounds has
a shape (`SHAPE_OF`), so MERRY is MBP E etc E. Neighbouring sounds with the same shape
are one shape: CHRISTMAS, K R IH S M AH S, is etc AI etc MBP AI etc.

The dictionary is in `web/static/cmudict/cmudict.txt.gz`, made from the copy xLights
ships by `web/scripts/build-cmudict.py`. It keeps each word's shapes rather than its
sounds, which makes it much smaller, so the script must be run again if the table of
shapes changes. It's only fetched when lyrics are edited, and unpacked with the
browser's `DecompressionStream`. Baking and playing never need it, because the shapes
are saved in the project.

A word the dictionary doesn't know is shown as unknown. Its shapes are guessed from its
letters (`guessSounds`) until it's given a sounds-like spelling, such as "chilly" for
"chilli", which is kept in the lyrics track's `spellings`.

### Timing

A phrase's words are spread evenly across it, as xLights does, in whole frames. Each
word's shapes are then spread across the word: shapes without a vowel, such as MBP, get
one frame each, and shapes with a vowel are held, sharing what's left. A word too short
for that has its shapes spread evenly, and any that get no frames are left out.

Moving the boundary between two words spreads both words' shapes again. Between phrases,
the mouth is at rest.

Lining words up with the singing automatically would need speech recognition, with large
models and new packages, so it's done by hand, with the waveform and the song playing,
as in xLights.

## Lyrics

Lyrics belong to the project, so they're saved and synced with it:

```ts
interface LyricsTrack {
  id: string;
  name: string;
  phrases: Phrase[];
  /** Sounds-like spellings for words the dictionary doesn't know: "chilli" → "chilly" */
  spellings: Record<string, string>;
}
interface Phrase    { id: string; start_frame: number; length_frames: number; text: string; words: Word[] }
interface Word      { start_frame: number; length_frames: number; text: string; shapes: ShapeSpan[] }
interface ShapeSpan { start_frame: number; length_frames: number; shape: MouthShape }
```

Each track is a lane on the timeline, with rows for the phrases, words and shapes. Several
faces can follow the same track, and a duet is two tracks.

The shapes are saved, not worked out each time, so a bake doesn't need the dictionary,
and shapes imported from xLights are kept as they were. Changing a word's text works its
shapes out again.

### Importing from xLights

`lyricsImport.ts` reads timing tracks from an xLights sequence (`.xsq`) or an exported
timing track (`.xtiming`). A track with rows for phrases and words is lyrics. If it also
has a row of shapes, they're kept as they are. If not, they're worked out from the
dictionary. Tracks with one row, such as beats, are left out. It reads the XML itself,
as there's no DOM in the tests to parse it with.

## Faces

A face is a picture with a frame named for each shape (`faces.ts`). On the Pictures page,
several images uploaded at once can be put together as one picture, a frame each, and
each frame keeps its image's name. See [Pictures](Pictures.md).

The shape, and whether the eyes are open or closed, come from the name. xLights' faces
are named like `Santa05_ai_eo.png`: AI, eyes open, and `_ec` for eyes closed. Any name
with a shape in it, such as `mbp.png`, works too.

So a face is kept, listed, synced and drawn like any other picture, and the Sync page
already knows a project that uses one needs it.

## The Face effect

The Face effect (`faceEffect.ts`) is a 2D effect, drawn with the Picture effect's
`drawFrame`, so it fits, fills and is seen straight on the same way.

At each frame it finds the shape in the chosen lyrics track, or rest when nothing is
being sung, and shows the frame for that shape. A face missing a shape uses the nearest
one it has, such as rest for etc. A face without the right eyes uses the other eyes, and
failing everything, its first frame.

**Eyes** are open, closed or blinking. Blinking closes them for 150 ms once in every few
seconds, at a time worked out from the clip's seed and which blink it is. So every bake
is the same, and two faces in different clips don't blink together.
