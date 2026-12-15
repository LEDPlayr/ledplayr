# Release Notes

## v1.2.0

15 December 2026

Every page now looks and works the same way, schedules play as they're set, and a long
show runs smoothly on a Raspberry Pi. LEDPlayr is also safer on a shared network: other
websites can't reach it through a browser.

### Highlights

- **One look throughout.** Icons, buttons, deleting, questions and messages look and
  work the same on every page, and pages fit beside the sidebar at any width.
- **Pink means the lights.** Buttons that change the real lights straight away are
  pink: Play, Stop, Start the scheduler, Start test, Try, and Bake and play.
- **Audio settings that stick.** The output chosen on the Settings page is kept when
  LEDPlayr restarts, and its volume can be set and muted there.
- **No gap in the sound** between the sequences of a playlist.
- **Big shows on small machines.** Baking, syncing and logs no longer need room in
  memory for a whole file, which a Raspberry Pi might not have.
- **Safer on the network.** Other websites can't make changes or read anything through
  a browser on the same network.

### Look and feel

- Icons are the same for the same action across every page, such as adding, editing,
  removing and moving things up and down, and are drawn in one consistent style.
- Buttons, badges, alerts and spacing are consistent across every page.
- Buttons that change the real lights straight away are pink: Play, Stop, Start the
  scheduler, Start test, Try, and Bake and play.
- Deleting looks and works the same everywhere: a red button that asks "Are you
  sure?" first, unless undo can bring it back.
- Questions, such as whether to leave a page without saving or replace a file, are
  asked in LEDPlayr's own dialog rather than the browser's.
- Every problem is said the same way, such as "Couldn't save Santa: …", and stays on
  screen long enough to read. Some failures were said only as the server's message,
  and some, such as a 3D model that couldn't be added, weren't said at all.
- An empty list says how to make the first one.
- Pages fit beside the sidebar at every window width, without cutting off buttons or
  scrolling sideways. Long names in the mixed-down audio list are shortened to fit.
- A playlist made from a project with a long name no longer overflows its label in the
  list. The name is cut short, and shown in full when pointed at.
- Every button that shows only an icon tells screen readers what it does. The Logs
  page's refresh button didn't.
- The sidebar highlights the page that's open, and the phone layout's title bar shows
  LEDPlayr's icon.
- The colour key on the Submodels page matches the lights it describes.

### Playing and scheduling

- A scheduled playlist that doesn't repeat plays once, then the lights stay dark until
  the schedule's next showing. It used to start again each time it ended, until the
  schedule's end time. Set the playlist to repeat to fill the whole time.
- When two schedules start at the same time, the first by name plays, and the Dashboard
  says the same one.
- The scheduler is started and stopped from the Dashboard. The sidebar's button for it
  has gone.
- There's no gap in the sound between the sequences of a playlist, as the audio output
  stays open for the whole show.
- If a show's audio can't play, the log says why.
- Shows keep steady timing, and the web app keeps answering, while sequences are baked,
  uploaded, synced or opened in the editor. A long bake could hold everything up for
  half a second.

### Settings

- The audio output chosen on the Settings page is kept when LEDPlayr restarts. It's
  saved as soon as it's picked, and the `[audio]` section of the config file is no
  longer used.
- The Settings page sets the output's system volume, and mutes and unmutes it.
- Setting the time on the Settings page sets the right time. It was out by the time
  zone's difference from UTC, such as an hour in British Summer Time.
- A time typed on the Settings page is read in the time zone chosen beside it, not the
  browser's. The zone starts on LEDPlayr's own, and using the browser's clock keeps the
  zone chosen. Both clocks are shown as a date and time.
- Scanning for Bluetooth speakers finishes after 5 seconds. With none nearby, it never
  finished, and Bluetooth kept looking.

### Large shows and small machines

- Baking a long show, syncing a large sequence or audio file, or opening a large log no
  longer needs room for all of it in memory.
- Syncing downloads into the storage folder rather than the system's temporary folder,
  which is in memory on recent Raspberry Pi OS.
- The Logs page opens a large log at once, and LEDPlayr keeps working while it does. It
  shows the last 256 KB, then fetches only the lines added, and nothing while the tab is
  hidden. It used to fetch the whole log every second. The whole log can be downloaded.
- With the log not written to files, the Logs page says so, rather than showing an
  error each time it opens.
- The Playlists and Sequences pages open faster with many of them, as they ask for
  everything at once rather than one at a time.
- Dragging and editing clips in the sequence editor no longer asks LEDPlayr for
  pictures and imported sequences each time. They're only fetched again when what a
  clip shows changes.
- A picture over 64 MB is refused. Pictures are made small enough for the lights before
  they're uploaded, so they're far smaller than that.

### Fixes

- In the sequence editor, trimming an audio clip twice quickly can't leave the Music
  effects following the first trim. The analysis of the older trim could finish last
  and replace the newer one.
- Saved camera views can be deleted on the Test Display page, with the button beside
  the chosen view.
- Deleting a schedule, camera view, 3D model, audio file, picture or project that isn't
  there says it wasn't found, rather than that it was deleted.
- Renaming a schedule renames it in one step. If that went wrong, both the old and the
  new one were kept, and both played.
- Saving a playlist that names a sequence that isn't there changes nothing, and says
  which sequence is missing. It used to leave the playlist with only the sequences
  before the missing one, and renamed if it was being renamed.
- A sequence that was in a baked playlist twice, and is dropped from it, is named once
  in the message about it.
- The Dashboard says "1 of Tree's 10 lights isn't wired", rather than "aren't".
- If the web app's port is already in use, LEDPlayr stops as it starts and says so. It
  used to carry on playing shows with no web app.

### API

- The API's paths follow one scheme, described in the architecture notes. A few have
  moved: camera views are at `/api/scene/{name}`, the time at `/api/config/time`, the
  audio output at `/api/config/audio/device`, and test patterns at `/api/pattern`.
  `/api/media` lists audio with its details. Creating something with `POST` refuses a
  name that's taken, where `PUT` replaces it.
- `PUT /api/config/time` takes the time without a zone, such as `2026-12-14T17:00:00`,
  and reads it in the zone sent with it.
- `GET /api/logs` answers with `enabled` and `files`.
- Baking refuses frames over 1 GB with 413.

### Security

- Uploaded files can't run script in the browser. A picture's original is always
  downloaded rather than shown, and one that's a web page or script is refused.
- Other websites can't make changes through a browser on the same network, such as
  starting shows or uploading files. Behind a reverse proxy, pass the original `Host`
  header on.
- LEDPlayr only answers to its IP address, its hostname, `localhost`, `.local` names, and
  names added to `hosts` in the config's `[web]` section. A website could otherwise give
  its own name LEDPlayr's address, and then read and change anything.
- Only real time zones can be set. Any file's path was accepted, and could become the
  system's time zone.
- The Settings page's list of time zones leaves out files that aren't time zones, such
  as `zone.tab`.

## v1.1.0

14 December 2026

The sequence editor grows up: it fills the window, works on many clips at once, and
splits a song into chapters that play as a playlist. Audio gets a page of its own, and
LEDPlayr says which projects need baking, and bakes them without opening them.

### Highlights

- **Edit many clips at once.** Select with a click, Shift or Ctrl, or a box, then move,
  resize, copy, paste, duplicate or delete them together. Drag them to another layer,
  or Ctrl-drag to copy.
- **Undo and redo** every change in the sequence editor.
- **Chapters.** Markers split a project into chapters, baked into a playlist that plays
  an intro once and then repeats a loop, or plays a chapter several times.
- **Transitions.** Clips can fade, wipe or dissolve in and out.
- **An Audio page,** with waveforms, which projects and sequences use each file, and
  renaming.
- **Which projects need baking,** on their cards and on the Dashboard, and baking them
  from the list.

### The sequence editor

- On a big enough screen the editor fills the window. Drag the bar under the preview to
  share it with the timeline; the preview stays the size it's given.
- The timeline scrolls by itself, keeping the ruler and the layers' names in view. The
  wheel scrolls it, Shift and the wheel from side to side, and the middle button drags
  it about. Space plays and pauses.
- The timeline's toolbar is icons, each with its name and key in a tooltip, and it
  remembers **Snap** and **Seconds**.
- **Select** draws a box around clips, and **Pan** drags the timeline with any button,
  for touch screens. V and H choose them.
- Selected clips move together, stopping when one meets another clip. Dragging the end
  of one moves that end of them all.
- **Start here** and **End here**, or `[` and `]`, start or end the selected clips at
  the playhead.
- Copied clips are kept in the browser, so they can be pasted into another project, even
  at another frame rate.
- **Duplicate layer** puts a copy of a layer and its clips below it.
- **Transitions** in and out: a fade, wipes up, down, left or right, out from the middle
  or in to it, or a dissolve, with a soft edge if wanted. A wipe runs across all of a
  layer's lights together, so it goes up the whole house.
- Lyrics phrases are selected, copied, pasted and deleted with clips, and their
  sounds-like spellings come with them into another project.
- **Duplicate** a project from the list of projects.
- The editor shows when there are unsaved changes, and asks before leaving with them.
- The pop-out preview says when the editor isn't open any more, and picks up again when
  it is.

### Chapters and playlists

- A marker lane under the ruler. Each marker starts a chapter that plays once, several
  times, or repeats until the show ends. A repeating chapter warns if its end doesn't
  lead back into its start.
- Baking a project with markers also bakes each chapter, with its own part of the audio,
  and a playlist of them, named after the project.
- Baking again updates the same playlist, so schedules that use it keep working. Its
  entries are kept in step with the project; its name, description and looping are
  yours to change. **Detach** makes it an ordinary playlist.
- Any sequence in a playlist can play several times in a row before the next one.

### Baking

- A project's card shows 🔥 when it needs baking: it's never been baked, it's changed
  since, or the layout has. Click it to bake the project as it was last saved.
- The Dashboard says when a scheduled sequence's project has changed since it was baked,
  so the show is playing an older version.
- A project baked with an earlier version is only said to have changed once it's been
  saved and baked again.

### Audio and pictures

- The **Audio** page, under Create, uploads, plays, renames and deletes audio, with each
  file's waveform, length, and the projects and sequences that use it. Renaming carries
  over to them. The Sequences page lists sequences only.
- Pictures say which projects show them, and deleting one that's in use warns first.

### Layout

- The Submodels page shows a model's submodels as soon as it's chosen, with lights
  already in one in orange. Pointing at a submodel in the list shows its lights.
- Alt-drag, or Option, Ctrl or Cmd, takes lights out of a submodel.
- Palette colours stop at their neighbours rather than swapping under the pointer, and
  arrows swap them. **Space evenly** spreads them out, and **Add stop** fills the widest
  gap.

### Settings and system

- The About page's details are on the Settings page, with when LEDPlayr was built.
- The theme and the editor's choices are remembered in the browser under `ledplayr.`
  names, kept from before.

### Fixes

- Deleting a sequence that's in a playlist, or a playlist that a schedule plays, says
  what uses it, rather than failing part-way with a database error.
- Delete buttons work when their icon is clicked, and are red throughout.
- A bake says if its playlist couldn't be made, rather than saying it was baked.
- The build date was always 1 January 1980.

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
