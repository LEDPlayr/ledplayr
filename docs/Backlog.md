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

## External link icon on the OpenAPI menu item

It leaves the app, unlike the rest of the menu, so show that with a small icon.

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
