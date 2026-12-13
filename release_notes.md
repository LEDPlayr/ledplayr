# Release Notes

## v1.0.1

13 December 2026

- The downloads run on older systems again, such as a Raspberry Pi that hasn't been
  updated. v1.0.0's needed a recent Linux, and wouldn't start on them.
- SQLite is built in, so LEDPlayr doesn't depend on the system's SQLite.

## v1.0.0

13 December 2026

LEDPlayr 1.0 is a whole show in one program. It has its own layout and its own sequence
editor, so a show can be built, played and looked after without xLights or FPP. A show
made in xLights can still be brought over, once, and carried on with in LEDPlayr.

### Highlights

- **A layout of your own.** Make models from shapes, or draw them on squared paper,
  arrange them in 3D in front of a scan of your house, and wire them to controllers as a
  list, with no channel numbers to work out.
- **A sequence editor.** Layers of effects on models, parts of models and groups, with
  audio, a live 3D preview, and baking in the browser. It works on a phone too.
- **27 effects,** from Twinkle and Chase to Fire, Fireworks and effects that follow the
  music, each running along the wire, across the view or through the space.
- **Pictures, GIFs and videos** on the lights, and **faces that sing** the words of a
  song.
- **Import from xLights,** with `ledplayr-import`, which xLights uploads to as if it were
  FPP.
- **Sync between LEDPlayrs,** so a show can be built on a laptop and played on a
  Raspberry Pi.
- **Buttons** that speak a written-down protocol, over serial or HTTP, and are set up in
  the web interface.
- **A Dashboard** that says what's playing, what's next, and what needs attention.

### The layout

- Models are made from six shapes: paths, arcs, round shapes such as trees and wrapped
  pipes, grids for matrices, icicles, and drawings on squared paper in layers.
- Every shape sets where its data starts and which way it runs, and **Data order** shows
  it.
- Lights are placed in metres, so effects move at the right speed, and meshes line up.
- Add one or more meshes, such as a scan of the house, with their own gamma. Draco
  compressed meshes are supported.
- **Trace** a path along the house, and keep a path's points stuck to it as they're
  dragged.
- Models imported from xLights can be **rebuilt as a shape**, which shows how close the
  new lights are to the old.
- Duplicate, resize, delete, undo and redo. Deleting says what uses a model first.
- **Submodels** are picked in 3D, by light or by whole strand.
- **Groups** of models and submodels are made on the Layout page.
- **Controllers** are wired with a list of models, in order, with lights to skip. Moving a
  model or changing the order never changes a sequence.
- **Test Lights** tests every model, or one model, submodel or group, with solid, chase
  and pattern tests, and a preview of the layout.
- Cameras are saved views, used by the preview and by 2D effects.

### The sequence editor

- Layers aimed at everything, a model, a submodel or a group, with blend modes and
  opacity.
- A group can run one effect across all its members, or on each separately.
- Each effect runs on each light, along the wire, across the view, or through the space.
  2D effects can be seen top-down, through a camera, or straight on.
- Effects are searchable and grouped: Basic, Movement, Nature, Music, Celebration and
  Pictures.
- Music effects follow the audio's bass, middle, treble and beats.
- Random-looking effects are the same in the preview and every bake.
- Each clip has one speed, and says how often it repeats, so it can be made a length that
  loops perfectly.
- Audio clips on their own lane, cut from longer files, with a waveform.
- Imported sequences can be used as clips.
- A frame rate for each project, and a ruler in frames or seconds that clips snap to.
- A pop-out preview, for a second screen, that follows edits as they're made.
- **Bake** turns a project into a sequence, with its audio mixed down. **Bake and play**
  plays it once on the real lights.
- Sequences baked for an older layout are marked out of date, and **Bake them all again**
  rebakes them.

### Pictures and lip sync

- The **Pictures** page keeps pictures, GIFs and videos, converted once into frames the
  size the lights need. The original is kept, to convert again at another size.
- The **Picture** effect fits, fills or stretches a picture across the lights, moves and
  scrolls it, and plays GIFs and videos.
- **Lyrics** lanes on the timeline turn words into mouth shapes using the CMU pronouncing
  dictionary. Words are fitted to the song by dragging.
- Lyrics can be imported from an xLights sequence (`.xsq`) or timing file (`.xtiming`).
- **Faces** are pictures made from several images, a frame for each mouth shape.
  xLights' faces work as they are.
- The **Face** effect sings a lyrics track, with eyes open, closed or blinking.

### Playing shows

- Play a sequence or playlist from the Dashboard, the Sequences and Playlists pages, or
  Test Lights.
- Playlists show how long they play, and warn about sequences that will never play.
- The Dashboard shows what's playing and for how long, what's next, and what needs
  attention: a stopped scheduler, controllers that can't be reached or are turned off,
  unwired lights, empty playlists, out-of-date sequences, missing files, and buttons
  that need looking at.
- Sequences, playlists, schedules and controllers are made and edited in dialogs.
- One Upload button for sequences and audio, which checks a sequence before it replaces
  anything.

### Sync

- The **Sync** page compares this LEDPlayr with another, and pushes or pulls the layout,
  meshes, cameras, audio, pictures, projects, sequences, playlists, schedules and
  buttons.
- Copying offers what each thing needs, such as a playlist's sequences.
- A sequence brings its channel map, so it plays as it was baked even if the layouts
  differ.

### Buttons

- Buttons follow [the button protocol](docs/internals/ButtonProtocol.md), version 1, through a
  serial receiver or over HTTP.
- A receiver can carry many buttons.
- Short, double and long presses can each do something different.
- Presses are acknowledged, so a button knows to stop resending.
- Each button has a key, given when it's added on the Buttons page, so no one else can
  press it.
- Battery, errors and when each button was last heard from are shown, and low batteries,
  quiet buttons and closed receivers need attention.

### Settings and system

- Set the time and time zone from the Settings page, or from the browser's clock.
- Scan for Bluetooth speakers, and choose the audio output.
- The menu is grouped into Show, Create, House and System.
- Release notes in the web interface.
- [Documentation](docs/README.md) for setting up a show, troubleshooting, and how
  LEDPlayr works inside.

### Fixes

- Requests could read or delete files outside the storage folder.
- Playing a single sequence or playlist, from the API or a button, did nothing.
- Later sequences in a playlist played too fast, to catch up.
- Turned-off controllers and playlist entries were still used.
- One unreachable controller could stop the whole program.
- FSEQ files with more than 255 blocks, or with names that aren't UTF-8, were misread.
- Uploading a sequence again duplicated its variables.
- Changing a sequence's audio lost the project it was baked from.
- The header took two rows on phones, with text that couldn't be read.

### Upgrading from 0.5

1.0 changes how a show is stored, so upgrading takes a few steps. Back up the database
and the storage folder first.

- **LEDPlayr no longer appears as an FPP player,** so xLights can't upload to it.
  Use `ledplayr-import` to bring a show over from xLights. See
  [Moving from xLights](docs/guide/FromXLights.md).
- **Convert your data.** The models, outputs, submodels and groups xLights uploaded are
  replaced by the layout. Stop LEDPlayr, then run:

  ```bash
  cargo run --release -p ledplayr-import -- convert \
      --database /usr/local/share/ledplayr/db.sqlite \
      --storage /usr/local/share/ledplayr/storage \
      --output /usr/local/share/ledplayr/converted \
      --scale 0.15
  ```

  This writes a converted copy, and doesn't change the original. Check its summary, then
  point `database_url` and `storage` in the config at the copy. `--scale` is the size of
  one unit of the old 3D view, in metres. Add `--shift-submodels` if your submodels are
  one light out.
- **The Outputs page is now Controllers,** wired with a list of models instead of
  channel numbers.
- **Buttons have to be set up again.** Buttons from 0.5 are removed. Rename each
  `[[buttons]]` section in the config to `[[receivers]]` and give it a `name`, then add
  the buttons on the Buttons page, and update their firmware to
  [the button protocol](docs/internals/ButtonProtocol.md).
- **The API has changed.** The FPP-style endpoints are replaced by LEDPlayr's own. See
  `/rapidoc` on your LEDPlayr.
- Two LEDPlayrs can only sync when they're the same version, so upgrade them together.

## v0.5.0

18 October 2025

- Buttons: play a sequence or playlist from a button on a serial port.
- Updated libraries.

## v0.4.3

30 November 2024

- Fixed schedules playing in the wrong order.
- Fixed outputs that weren't in order.
- Updated libraries.

## v0.4.2

24 November 2024

- A model viewer.
- Optimised builds by default.

## v0.4.1

9 November 2024

- System stats show memory used, not memory free.

## v0.4.0

9 November 2024

- Meshes, and saved camera positions.
- An animated preview of the display.

## v0.3.2

1 November 2024

- Fixed output to submodels.

## v0.3.1

31 October 2024

- Fixed the Outputs page.

## v0.3.0

29 October 2024

- Test models with patterns.
- A bad FSEQ file no longer stops LEDPlayr.

## v0.2.0

16 October 2024

- Logging to files, and a Logs page.
- Dark mode.
- Uploading the same sequence more than once.
- Fixed reading FSEQ files.

## v0.1.0

11 October 2024

- The first release: a sequence player and scheduler, with a web interface.
