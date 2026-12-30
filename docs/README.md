# LEDPlayr Documentation

LEDPlayr plays light shows: it keeps the layout of your lights, makes sequences for them,
and plays those sequences to your controllers on a schedule. It runs on anything from a
Raspberry Pi to a laptop, and everything is done from its web interface.

## Running a show

For anyone setting up LEDPlayr, building a show with it, or working out why something
isn't right.

- [Installing](guide/Installing.md): downloading, every config option, running it as a
  service, and upgrading.
- [Moving from xLights](guide/FromXLights.md): bringing a show over with
  `ledplayr-import`.
- [The layout](guide/Layout.md): models, shapes, submodels, groups, controllers, meshes
  and cameras.
- [Sequences](guide/Sequences.md): the sequence editor, effects, pictures, lip sync,
  baking, playlists and schedules.
- [Syncing](guide/Sync.md): building on one LEDPlayr and playing on another.
- [Building shows with an AI](guide/MCP.md): connecting one, such as Claude, and the
  programs that help it with songs.
- [Buttons](guide/Buttons.md): receivers, adding buttons, and what they do.
- [Troubleshooting](guide/Troubleshooting.md): what each "needs attention" message
  means, and what to do when the lights don't do what you expect.

## How it works

For anyone changing LEDPlayr, or wanting to know why it works the way it does.

- [Architecture](internals/Architecture.md): the server's tasks, what's stored where, the
  database, the API and the web app.
- [The layout model](internals/Layout.md): nodes, shapes, channel maps and wiring.
- [The sequence editor](internals/SequenceEditor.md): projects, layers, effects,
  cameras, audio and baking.
- [Pictures](internals/Pictures.md): converting, storing and drawing pictures.
- [Lip sync](internals/LipSync.md): words into mouth shapes, and faces.
- [Syncing](internals/Sync.md): manifests, comparing and copying.
- [The MCP server](internals/MCP.md): how an AI's tools draw and bake without a browser.
- [The player](internals/Player.md): the scheduler, playing sequences, sending to
  controllers, and what needs attention.
- [The button protocol](internals/ButtonProtocol.md): what button firmware sends and
  receives.
- [Style guide](internals/StyleGuide.md): how the web app looks and reads: icons,
  buttons and wording, and the checks that keep it that way.
