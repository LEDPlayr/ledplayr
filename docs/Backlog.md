# Backlog

Ideas to come back to. Larger pieces of work have their own plan in this directory.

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

## Play a sequence or playlist from the UI

The player can be stopped, following the schedule, playing a playlist, playing a sequence,
or testing, and the server can already play a single sequence or playlist
(`/api/player/sequence/{sequence}` and `/api/player/playlist/{playlist}`). Nothing in the
UI uses them yet. They're for one-off shows, and for testing the lights. They could go on
the Test Display page, beside the test patterns. The sequence editor could have **Bake and
play**, to see a project on the real lights straight away.

## Create and edit things the same way on every page

Each page that keeps a list of things creates and edits them differently:

- **Schedules:** a collapsible "Create / Update Schedule" form above the list. Editing a
  row fills it in.
- **Playlists:** a collapsible "Create a New Playlist" form, then a choice of playlist in
  "Edit Playlists", which edits it in place below.
- **Sequences:** edited in place in the list, each with its own Save.
- **Controllers:** a list with **New controller**, and a "New Controller" or "Edit
  Controller" panel after it.
- **Buttons:** only listed. They appear when the button receiver reports them, and
  can't be changed here.
- **Clips** in the sequence editor: a dialog.

One way for all of them would be easier to learn: the list first, with a **New** button,
and creating and editing both in a dialog like the clip editor's, which also suits a
phone. The pages' forms would move into the dialogs mostly as they are.

**Decided:** dialogs.

## Lip sync

A face whose mouth follows the words of a song by itself, as xLights' Faces effect does.
In `coloured_house`, Santa sings this way on the Matrix. The pictures plan only does it by
hand, with a clip for each mouth shape, so this would add the timing: words or sounds
lined up with the song, each picking a mouth picture.

**Needs:** pictures, from `docs/Images.md`.
