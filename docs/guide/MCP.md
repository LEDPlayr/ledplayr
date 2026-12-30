# Building shows with an AI

LEDPlayr has an MCP server, so an AI that can use tools, such as Claude, can build a show
for you. It can add to the layout, find the beats and sections of a song, make a project
for it, look at pictures of what it's made, and bake it.

It works best on a LEDPlayr that isn't playing a show, such as one on a laptop:

1. Pull the layout from the LEDPlayr that plays the show, on the [Sync](Sync.md) page, so
   what's made fits your lights.
2. Build the show with the AI. Open the project in the sequence editor to watch it with
   the music, and to change anything by hand.
3. Push the sequences and playlists back from the Sync page.

The AI can't do the last step, or play anything. A schedule it makes starts turned off.

## Setting it up

The MCP server is one file that needs [Node.js](https://nodejs.org) 22 or later. Build it
from LEDPlayr's source:

```bash
cd web
pnpm install
pnpm run build:mcp
```

That makes `web/build-mcp/ledplayr-mcp.mjs`, which can be moved anywhere. Then tell the AI
about it. For Claude Code:

```bash
claude mcp add ledplayr -e LEDPLAYR_URL=127.0.0.1:3000 -- node /path/to/ledplayr-mcp.mjs
```

Other programs have a file of MCP servers, which usually looks like this:

```json
{
  "mcpServers": {
    "ledplayr": {
      "command": "node",
      "args": ["/path/to/ledplayr-mcp.mjs"],
      "env": { "LEDPLAYR_URL": "127.0.0.1:3000" }
    }
  }
}
```

`LEDPLAYR_URL` is the LEDPlayr to build on, as you'd type it on the Sync page. It's
`127.0.0.1:3000` if it's left out.

The MCP server should be built from the same version as the LEDPlayr it talks to.

## Helping it with songs

An AI can't hear the song. LEDPlayr works out the tempo, beats and sections itself, which
is good enough to start with, but it only says which sections sound alike, not which is
the chorus. Programs made for this do better, and are used if they're installed on the
same computer as the MCP server. None are needed, and the AI is told which are there.

| Program                                                                                                                                                                        | Adds                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| [`allin1`](https://github.com/mir-aidj/all-in-one)                                                                                                                             | Tempo, beats, bars, and named sections such as verse and chorus. The most useful. |
| [`beat_this`](https://github.com/CPJKU/beat_this)                                                                                                                              | Accurate beats and bars, without sections                                         |
| [`whisperx`](https://github.com/m-bain/whisperX), [`whisper-ctranslate2`](https://github.com/Softcatala/whisper-ctranslate2) or [`whisper`](https://github.com/openai/whisper) | The words of the song, and when each is sung                                      |
| [`demucs`](https://pypi.org/project/demucs/)                                                                                                                                   | Takes the music away from the singing first, so Whisper hears the words better    |
| [`ffmpeg`](https://ffmpeg.org)                                                                                                                                                 | Reads more kinds of audio. MP3, FLAC, Ogg Vorbis and WAV work without it.         |

A program is found if its command is on the `PATH` the AI's program was started with. They
can take many minutes for each song without a graphics card, so what they find is kept, in
`~/.cache/ledplayr-mcp`, and each song is only worked out once. Set
`LEDPLAYR_WHISPER_MODEL` to use a different Whisper model, such as `small` on a slow
computer.

The AI can also look a song's lyrics up on [LRCLIB](https://lrclib.net), a free website,
which often has when each line is sung. That sends the song's title and artist to the
website, and nothing else.

## What to know

- **Close the project in the editor while the AI's changing it.** The editor doesn't see
  the changes until it's reloaded, and whichever saves last wins.
- **Pictures and faces are for the web app.** A project that has them can still be
  changed, but not previewed or baked by the AI. It can add lyrics, for you to add a face
  to.
- **Say what you want.** Colours, a mood, which models matter most, and which part of the
  song is the big moment all help more than "make a show".
- **Check the wiring.** If the AI adds models for real lights, the number of lights and
  the end they start from have to match. The Layout page can test them.
