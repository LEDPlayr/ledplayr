# Buttons

A button is a real button around the show, such as one in the garden that a visitor
presses to start a song. Each can do something different for a press, a double press and
a long press.

A button reaches LEDPlayr in one of two ways:

- **Through a receiver:** a device plugged into LEDPlayr's computer, usually by USB, that
  passes on messages from buttons, such as by radio. One receiver can have many buttons.
- **Over HTTP:** a button on the network, such as an ESP32 on WiFi, sends to LEDPlayr
  itself.

The button's firmware isn't part of LEDPlayr. What it sends and receives is in the
[button protocol](../internals/ButtonProtocol.md).

## Adding a receiver

Receivers are in the config file, one section each:

```toml
[[receivers]]
name = "Garden"                     # Shown on the Buttons page
device = "/dev/serial/by-id/usb-…"  # Use a /dev/serial/by-id path if there is one
baudrate = 9600                     # Defaults to 9600
```

A path under `/dev/serial/by-id` stays the same when things are plugged in in a different
order, unlike `/dev/ttyUSB0`. Restart LEDPlayr after changing the config. The user
LEDPlayr runs as needs permission to open the port, which usually means being in the
`dialout` group.

If the port can't be opened, the Buttons page says so, and LEDPlayr keeps trying, so a
receiver can be plugged in later.

## Adding a button

On the Buttons page, add a button to a receiver, or to HTTP. LEDPlayr gives it:

- an **ID**, a number from 1 to 65535, and
- a **key**, 22 letters and digits.

Both go into the button's firmware. **Copy** copies them together. A message without the
right key is ignored, so no one else on the network, or near the receiver, can press a
button they haven't been given. If a key gets out, **New key** makes another, and the old
one stops working.

A button's messages are only taken from where it was added: one added to the Garden
receiver is ignored through any other receiver, or over HTTP. To move it, change **Heard
through**.

## What a press does

Each kind of press, **Press**, **Double press** and **Long press**, can:

- play a playlist,
- play a sequence,
- go back to the schedule,
- stop, or
- do nothing.

The button decides which kind of press it was, as only it can time them. The play button
beside each saves, then does what that press does, as if the button had been pressed.

## Keeping an eye on them

The Buttons page shows each button's battery, if it reports one, any error it reported,
and when it was last heard from and last pressed. It updates every few seconds.

The Dashboard says a button needs attention when:

- its battery is below 20%,
- it's been heard from before, but not for 15 minutes,
- its receiver's port isn't open, or
- its receiver isn't in the config any more. Add the receiver back, or move the button to
  another.

See [Troubleshooting](Troubleshooting.md).
