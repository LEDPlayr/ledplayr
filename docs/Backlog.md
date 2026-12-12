# Backlog

Ideas to come back to. Larger pieces of work have their own plan in this directory.

## Home page dashboard

The home page only shows the logo. Make it show what's useful at a glance:

- What's playing now, and how far through it is
- What's up next, and when
- Controls to stop, or start the scheduler
- Anything that needs attention, such as controllers that can't be reached, models that
  aren't wired, or sequences that are out of date

**Needs:** `/api/player` only returns a status such as `scheduler` or `sequence`. It would
also need the current playlist, sequence and position, and the next schedule. The player
already knows when a controller can't be reached, but only logs it.

## Compress the house mesh

The local one is 138 MB, so it takes a while to appear, especially from a Pi. Waiting for a
newer scan of the house. Most of a scan's size is usually its textures, so try resizing
those first.

## Sequence editor on phones

The column of layer names takes up almost the whole width, which leaves no room for the
timeline.

## Compress frames sent to the sequence editor

Imported clips fetch every frame they show, uncompressed: about 6 KB a frame for the local
layout, or 40 MB for a three-minute song at 25 ms. That's fine on a home network, but slow
from a Pi over Wi-Fi. LED frames compress very well, so sending them gzipped would help.

## Sequence editor pop-out

The pop-out preview is meant for a second monitor, but it has scroll bars, and the main
window keeps showing its own preview. Opening the pop-out should hide the preview in the
main window, and closing it should bring the preview back. Only one pop-out should open at a
time.

## Repeats every

The clip form could say how long an effect takes to come back to where it started, in
seconds and frames, so a clip can be made a length that loops perfectly. Each effect would
work it out from its settings and the clip's speed: Stripes come round when every colour
has passed, a Colour Wash when it's been through its palette. Effects that are random, like
Twinkle and Sparkle, never repeat exactly, so they'd say so. When the time isn't a whole
number of frames, it could suggest the shortest length that is, such as "4 times round is
exactly 100 frames".

## Frame rate

Every project is made at 25 ms a step, 40 frames a second, and it can't be changed. It could
be chosen when a project is made, and changed later. Changing it means converting each
clip's start and length, which are counted in frames, to keep them at the same times.
Imported clips start at a time in milliseconds, so they stay as they are.

## Play a sequence or playlist from the UI

The player can be stopped, following the schedule, playing a playlist, playing a sequence,
or testing, and the server can already play a single sequence or playlist
(`/api/player/sequence/{sequence}` and `/api/player/playlist/{playlist}`). Nothing in the
UI uses them yet. They're for one-off shows, and for testing the lights. They could go on
the Test Display page, beside the test patterns. The sequence editor could have **Bake and
play**, to see a project on the real lights straight away.

## Lip sync

A face whose mouth follows the words of a song by itself, as xLights' Faces effect does.
In `coloured_house`, Santa sings this way on the Matrix. The pictures plan only does it by
hand, with a clip for each mouth shape, so this would add the timing: words or sounds
lined up with the song, each picking a mouth picture.

**Needs:** pictures, from `docs/Images.md`.
