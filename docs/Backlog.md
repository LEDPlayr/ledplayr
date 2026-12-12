# Backlog

Ideas to come back to. Larger pieces of work have their own plan in this directory.

## Compress the house mesh

The local one is 138 MB, so it takes a while to appear, especially from a Pi. Waiting for a
newer scan of the house, which has to wait until the Christmas lights are down so they
aren't in it. Most of a scan's size is usually its textures, so try resizing
those first.

## Lip sync

Has its own plan: `docs/LipSync.md`.

## Webcam checking and mapping

From the original README: a webcam watching the lights. The lights flash their own
numbers as a binary code, each pattern followed by its inverse, so about 25 photos find
every light, rather than one photo per light. In order of size:

1. **Check the lights:** show where each light was seen, list the ones that weren't,
   and catch the wrong colour order with an all-red photo. No 3D needed.
2. **Compare with the layout,** by lining the photo up with a camera's view of the house.
3. **Place lights automatically,** where the ray from the camera through each light
   hits the house mesh.

Browsers only allow a camera on HTTPS or `localhost`, so this works from a laptop running
LEDPlayr, not a phone on the Pi. Best tried while the lights are up.
