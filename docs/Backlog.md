# Backlog

Ideas to come back to. Larger pieces of work have their own plan in this directory.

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

## Syncing words with the audio

Lyrics are spread evenly across a phrase and then dragged to fit the singing, as in
xLights, which doesn't place words from the audio itself. Outside tools do it: they
separate the vocals (often with Demucs), find when each word is sung with a speech model
such as Whisper, match those words to the lyrics, and write an `.xtiming` file. LEDPlayr
already imports those. Doing it here would mean either running a model like that
(too heavy for a Pi, so on a laptop or in the browser) or something simpler, such as
snapping word boundaries to vocal onsets found from the audio. Each step would still need
fixing by hand.

## Buttons

Buttons connect by serial and send one JSON object per line, which updates their status
and, when `input` is true, does their action. What's there now grew up with one piece of
hardware:

1. **Define the wire protocol:** write down the messages, which fields are needed, and
   what a button should expect back, and check the server copes with bad lines rather
   than stopping (it currently panics on a read error).
2. **A sample repo** with code for a button, such as for an ESP32 or Arduino, that
   speaks the protocol.
3. **Set what a button does from the UI.** The API can already set a button's action
   (play a sequence or playlist, run the schedule, or stop), but the Buttons page only
   shows their status.
