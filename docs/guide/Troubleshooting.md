# Troubleshooting

## Needs attention

The Dashboard lists anything that will stop the show playing as it should, with a link
to where it's put right.

| Message | What to do |
|---|---|
| The scheduler isn't running, but *schedule* should be on until *time*. | A sequence or test was played by hand, or the scheduler was stopped. Press **Start the scheduler**. |
| There's no layout, so nothing can be played. | Make one on the Layout & Groups page, or import one. See [The layout](Layout.md). |
| *Controller* couldn't be sent to, since *time*: *error* | See [The lights don't light](#the-lights-dont-light). |
| *Controller* is turned off, so *models* won't light. | Turn it on, on the Controllers page, or wire the models to another. |
| *Models* aren't wired to a controller, so won't light. | Wire them, on the Controllers page or with **Controller** on the Layout page. "3 of Tree's 100 lights" means part of a model is wired and part isn't. |
| The *name* playlist is scheduled, but has nothing in it to play. | Add sequences to it, or turn on the ones that are turned off. |
| *Sequences* were baked before the layout last changed, so might not look right. | **Bake them all again** on the Sequences page. |
| *Project* has changed since it was baked, so the show plays the version from before. | Bake it again, with 🔥 on its card on the Sequence Editor page, or from the editor. Only projects whose sequences are scheduled are said. |
| *Sequence*'s file is missing, so it can't be played. | Upload it again, bake it again from its project, or pull it from another LEDPlayr. |
| *Sequence*'s audio, *file*, is missing, so it'll play without it. | Upload the audio again on the Audio page. |
| *Buttons* are low on battery. | Change or charge their batteries. Low is below 20%. |
| *Buttons* haven't been heard from for a while. | Their batteries may be flat, or they may be out of range of the receiver. This shows after 15 minutes, and only for buttons that have been heard from before. |
| Receiver *name* at *device* isn't open, so its buttons can't be heard. | Check it's plugged in, and that LEDPlayr can open the port. See [Receivers](#receivers). |
| *Buttons* on receiver *name*, which isn't in the config, so they're refused. | Move them to another receiver on the Buttons page, or add the receiver back to the config. |

## The lights don't light

LEDPlayr sends to controllers with DDP, over UDP, to port 4048. UDP doesn't say whether
anything received it, so LEDPlayr can only report a problem when it can't send at all.
Then the Dashboard says why.

- **"Failed to open a port":** LEDPlayr uses a local UDP port for each controller, from
  4048 up. Something else on the machine is using one, often another player such as FPP.
- **A network error:** check the controller's address on the Controllers page, and that
  LEDPlayr's machine is on the same network.

If nothing is reported but the lights stay dark:

- Check the controller is turned on, on the Controllers page, and that its address is
  right.
- Check the controller accepts DDP. Some need it turned on, or only listen for E1.31 or
  Art-Net by default.
- Try the Test Lights page. If the preview lights but the real lights don't, the problem
  is between LEDPlayr and the controller.

## The lights are wrong

- **The wrong lights light, or a model is lit from the wrong end:** the wiring order or
  data order doesn't match the real wiring. Run a **Chase** on the Test Lights page, and
  compare it with **Data order** on the Layout page. Change the order on the Controllers
  page, or the shape's start and direction on the Layout page. Lights on the wire that
  aren't in any model need **Lights to skip** in their place.
- **Everything after a point is shifted:** a model before it has more or fewer lights
  than the real one.
- **The colours are wrong,** such as red showing green: the controller's colour order,
  such as RGB or GRB, is set on the controller, not in LEDPlayr.
- **A test says a model can't be tested as it isn't RGB:** tests are only for models with
  three channels a light.
- **A sequence looks wrong on some models only:** the layout has changed since it was
  baked. Bake it again. Imported sequences can't be baked again, so put back the models
  that changed, or rebuild the sequence in the editor.

## Sequences

- **"The layout has changed. Reload the project and bake it again.":** the layout was
  saved while the bake was running. Reload the editor and bake again.
- **"The layout was changed somewhere else. Reload it and try again.":** the layout was
  saved in another tab, or synced, after you opened it.
- **An uploaded `.fseq` is refused:** LEDPlayr plays FSEQ version 2, compressed with zstd
  and not sparse. It also needs the layout to have been imported from xLights, with at
  least as many channels as the sequence. See [Uploading
  sequences](Sequences.md#uploading-sequences).
- **"It's playing. Stop it, then try again.":** a sequence can't be replaced while it's
  playing.

## Syncing

See [When it doesn't work](Sync.md#when-it-doesnt-work).

## Receivers

- **The port isn't open:** check the device path in the config is right. Paths under
  `/dev/serial/by-id` don't change; `/dev/ttyUSB0` can. Check LEDPlayr's user can open it,
  usually by being in the `dialout` group. Then restart LEDPlayr.
- **A button isn't heard:** check its ID and key match the Buttons page exactly, and that
  it was added to the receiver it's sending through. Messages for the wrong receiver, or
  with the wrong key, are ignored, and the log says why.

## Audio and Bluetooth

- **No sound:** check the output and its volume in the Settings page's Audio panel.
  The volume and mute button there are the system's own, as `alsamixer` shows them.
  The user LEDPlayr runs as needs to be able to use the sound card, usually by being in
  the `audio` group. If a show still plays silently, the log says why.
- **Bluetooth speakers aren't found:** Bluetooth uses BlueZ, so `bluetoothd` must be
  running. Connect speakers on the Settings page. **Scan for devices** looks for 5
  seconds, so put the speaker in pairing mode first, then scan again if it isn't listed.

## "Changes can't be made from another website"

LEDPlayr refuses changes that a browser says came from a page on another website, so
a site open in a browser on the same network can't start shows or upload files. The
page's address has to match the one LEDPlayr was reached at. Behind a reverse proxy,
pass the original `Host` header on, such as nginx's `proxy_set_header Host $host;`.
Programs that aren't browsers, such as another LEDPlayr or `curl`, aren't affected.

## "LEDPlayr doesn't answer to ..."

LEDPlayr only answers to the names it's reached by: its IP address, its hostname,
`localhost` and names ending in `.local`, such as `ledplayr.local`. That stops a website
from giving its own name LEDPlayr's address to get round the check above. To reach it by
another name, such as a DNS name on your network or a reverse proxy's, add that name to
`hosts` in the `[web]` section of the config, then restart LEDPlayr. The log says which
name was refused.

## The time is wrong

Schedules follow the clock of the machine LEDPlayr runs on. Check its time and time zone
on the Settings page. To change them, choose the zone, then type the time as a clock
there should read, or use this browser's clock. Changing them needs LEDPlayr to run as
root, or with `CAP_SYS_TIME`. Most machines set their own time from the network.

## The log

The log says what LEDPlayr is doing, and why something failed. It goes to standard
output, so with systemd:

```bash
journalctl -u ledplayr -f
```

With a `[log]` section in the config, it's also written to files, which the Logs page
shows. It shows the end of the chosen file, and new lines as they're written; the whole
file is in its download. `RUST_LOG=debug` logs much more, such as the scheduler checking for shows every
10 seconds. See [Installing](Installing.md).
