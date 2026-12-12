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

## Lip sync

A face whose mouth follows the words of a song by itself, as xLights' Faces effect does.
In `coloured_house`, Santa sings this way on the Matrix. The pictures plan only does it by
hand, with a clip for each mouth shape, so this would add the timing: words or sounds
lined up with the song, each picking a mouth picture.

**Needs:** pictures, from `docs/Images.md`.
