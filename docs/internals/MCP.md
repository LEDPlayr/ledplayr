# The MCP server

The MCP server (`web/src/mcp/`) gives an AI tools to build shows with, over the
[Model Context Protocol](https://modelcontextprotocol.io). It's a program of its own that
runs in Node, talks to the AI's program over standard input and output, and to LEDPlayr
through its API, like the browser. See [Building shows with an AI](../guide/MCP.md) for
using it.

## Why it's with the web app

Effects, shapes and baking are only in the web app, so that there's one implementation of
each. An MCP server in the Rust program would need another. This one imports the web app's
own modules from `web/src/lib`, so what it previews and bakes is what the editor would.

`pnpm run build:mcp` bundles it, with everything it uses, into one file. Nothing in the web
app imports it, so it isn't in LEDPlayr's binary.

| File                  | What                                                          |
| --------------------- | ------------------------------------------------------------- |
| `main.ts`             | Starts it                                                     |
| `browser.ts`          | Stand-ins for the parts of a browser that baking uses         |
| `server.ts`           | The tools, and what they tell the AI                          |
| `show.ts`             | Loading and saving through the API, songs, and baking         |
| `build.ts`            | Makes layers and clips from what's asked for, and checks them |
| `shapes.ts`           | Makes models                                                  |
| `song.ts`             | Finds beats, bars and sections                                |
| `songHelpers.ts`      | Uses programs that do that better, and that hear words        |
| `lyrics.ts`           | LRCLIB, and lines into a lyrics track                         |
| `render.ts`, `png.ts` | Draw the previews                                             |

## Without a browser

Drawing is plain TypeScript, so runs in Node as it is. `browser.ts` stands in for the rest:

- `fetch` of an address such as `/api/media/…` goes to the LEDPlayr it's connected to.
- `AudioContext` decodes with `audio.ts`: WAV itself, MP3, FLAC and Ogg Vorbis with
  WebAssembly, and anything else with `ffmpeg` if it's there.
- `OfflineAudioContext` mixes clips, resampling with a windowed sinc.

Pictures would need a canvas too, so aren't supported. Projects that show any are refused,
rather than baked with the pictures missing.

## Checking

The server stores a project as it's sent, and the editor's forms are what usually keep one
right. So `build.ts` does what they would: every target, effect, dimension, setting and
camera has to exist, numbers have to be in the range the effect's settings give, and clips
in a layer can't overlap. An error says what would have worked, as the AI reads it and tries
again. The settings come from `effects.ts`, so a new effect needs nothing here.

A change is loaded, made, checked and saved whole, so a mistake in one clip saves nothing.
Changes are made one at a time (`inTurn`), as AIs often ask for several at once. That's only
within the MCP server: projects have no revision, so a save in an open editor still
replaces what the AI did. Layouts have one, so a clash there is refused.

A bake is refused if a sequence with its name wasn't baked from the same project.

## Songs

`song.ts` works from the same envelope the Music effects use, at 10 ms a frame:

1. **Onsets:** how much louder the bass, middle and treble each get, added up.
2. **Tempo:** the time after which the onsets are most like themselves, preferring
   tempos near 120 beats a minute.
3. **Beats:** the ones that best fit both the onsets and the tempo, by dynamic programming,
   after Ellis (2007).
4. **Bars:** four beats, starting on whichever of the four has the most bass coming in. It's
   a guess, and wrong for a waltz.
5. **Sections:** where the four bars before sound most different from the four after.
   Sections that sound alike get the same letter.

If a helper gives beats, they're used in place of 1 to 3, and its bars and sections if it has
them. Helpers are run without a shell, on a WAV of the song in a folder that's deleted
afterwards. If one fails, the next is tried, and the AI is told what went wrong. Results
are kept on disk by a hash of the audio.

To add a helper, add it to `RHYTHM` or `WORDS` in `songHelpers.ts`, in order of how good it
is, with a function that reads what it writes, and to `ADDS`, which is what the AI's told it
would add.

## Slow work

Many MCP clients give up on a tool after a minute, and helpers can take much longer.
`patiently` (`jobs.ts`) answers after 45 seconds that it's still working, and calling the
tool again with the same arguments carries on waiting for the same work.

## Seeing the show

An AI can only judge what it can see, so `preview` draws two kinds of picture. **Frames**
show the lights from the front or through a camera, for how a moment looks. A **timeline**
has time from left to right and a band for each model, for how it moves and whether it's in
time with the beats marked along the top. Both use `composite`, like the editor.
