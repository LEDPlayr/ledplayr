# Button Protocol

Version 1

This is how buttons talk to LEDPlayr. A button is anything that tells LEDPlayr it's been
pressed, such as a battery button in the garden that a visitor presses to start a song.
What a press does is set on LEDPlayr's Buttons page. The button only says that it was
pressed, and how.

A button reaches LEDPlayr in one of two ways:

- **Through a receiver:** a device plugged into LEDPlayr's computer by serial, usually
  USB. It passes on messages from one or more buttons, which reach it by radio, for
  example. It passes LEDPlayr's replies back to them.
- **Over HTTP:** a button on the network, such as an ESP32 on WiFi, sends its messages to
  LEDPlayr itself.

The messages are the same either way.

## Setting a button up

1. **Receivers only:** add the receiver to LEDPlayr's config file and restart LEDPlayr:

   ```toml
   [[receivers]]
   name = "Garden"                     # Required, shown on the Buttons page
   device = "/dev/serial/by-id/usb-…"  # Required
   baudrate = 9600                     # Optional, defaults to 9600
   ```

   Use a port under `/dev/serial/by-id` if there is one. Its name stays the same when
   devices are plugged in in a different order.

2. On the Buttons page, add a button to the receiver, or to HTTP. LEDPlayr gives it an
   **id**, a number from 1 to 65535, and a **key**, 22 letters and digits.
3. Put the id and key into the button's firmware.
4. Choose what each kind of press does.

A button's messages are only accepted from where it was added. A button added to the
"Garden" receiver is refused through any other receiver or over HTTP. To use it somewhere
else, move it on the Buttons page.

If a key gets out, replace it on the Buttons page. The old key stops working at once.

## Messages

Each message is one JSON object, in UTF-8.

### Fields in every message

| Field | Type | |
|---|---|---|
| `v` | number | The protocol version: `1`. |
| `button` | number | The button's id. |
| `key` | string | The button's key. |
| `type` | string | `press` or `status`. |

Fields LEDPlayr doesn't know are ignored, so later versions can add to messages.

### Press

Sent once each time the button is pressed:

```json
{"v":1,"button":3,"key":"Vb7Qk2mXz9RtLp4Hs1NcWe","type":"press","kind":"short","seq":17}
```

| Field | Type | |
|---|---|---|
| `kind` | string | Optional: `short`, `double` or `long`. It's `short` if left out. |
| `seq` | number | Required: 0 to 65535. |

**`kind`:** the button decides which kind of press it was, because only it knows the
timing. Each kind can do something different, and a kind with nothing set does nothing.
How long counts as a long press, or how quick a double press must be, is up to the
button.

**`seq`:** a number the button counts up by one for each new press, going back to 0
after 65535. It starts anywhere, so it doesn't need to be stored when the power goes.

**Resending:** messages can get lost, so a button should resend a press until it's
acknowledged. Wait about 1 second for an acknowledgement, and send again with the same
`seq`, up to 5 times. LEDPlayr treats a press with the same `seq` as that button's
previous press, within 10 seconds of it, as a resend. A resend is acknowledged again but
isn't done again.

### Status

Says how the button is. Send one when it starts, when something changes, and at least
every 5 minutes. The Buttons page marks a button that hasn't been heard from for 15
minutes.

```json
{"v":1,"button":3,"key":"Vb7Qk2mXz9RtLp4Hs1NcWe","type":"status","battery":87,"error":""}
```

| Field | Type | |
|---|---|---|
| `battery` | number | Optional: the battery left, as a percentage, from 0 to 100. Leave it out if the button isn't on a battery. |
| `error` | string | Optional: what's wrong, in words, to show on the Buttons page, or `""` when nothing is. |

An error stays on the Buttons page until a status report arrives without one. A status
report never does a button's action.

Any message from a button, a press included, counts as hearing from it.

### Acknowledgement

LEDPlayr answers every press it understood, resends included:

```json
{"v":1,"button":3,"type":"ack","seq":17,"done":true}
```

| Field | Type | |
|---|---|---|
| `button`, `seq` | number | The press it's answering. |
| `done` | boolean | Whether the press did something. |
| `error` | string | Only when the press was refused: `"unknown"`. |

`done` is `false` when:

- that kind of press has nothing set to do,
- the press was a resend, which was done the first time,
- or the press was refused, with `"error":"unknown"`. That's when LEDPlayr has no button
  with that id, the key is wrong, or the button was added somewhere other than where the
  press came from. A button can show this to say it isn't set up yet.

Status reports aren't acknowledged.

## Through a receiver

- The serial line is 8 data bits, no parity, 1 stop bit, at the speed in the config.
- Each message is one line ending in `\n`. A `\r` before it is ignored. A line can be up
  to 1024 bytes long.
- Acknowledgements are written back to the receiver in the same way, as one line each.
  The receiver gets them for all its buttons, and passes each on to the button it names.
  It should ignore lines with a `type` it doesn't know, as later versions may send more.
- LEDPlayr skips a line it can't read, logs why, and carries on with the next line.
- If the port goes, such as when it's unplugged, LEDPlayr tries to open it again every
  few seconds.

## Over HTTP

Send each message on its own:

```http
POST /api/buttons/message HTTP/1.1
Host: ledplayr.local:3000
Content-Type: application/json

{"v":1,"button":3,"key":"Vb7Qk2mXz9RtLp4Hs1NcWe","type":"press","seq":17}
```

| Answer | When |
|---|---|
| `200`, with the acknowledgement as its body | A press, including a refused one, which has `"error":"unknown"` |
| `204` | A status report that was accepted |
| `403` | A status report that was refused, for the same reasons as a press |
| `400` | A message LEDPlayr couldn't read, or the wrong version |

A request that gets no answer, or fails, can be resent like a lost press.

## Security

A key stops anyone pressing a button without being given its key. Some things are left to
the hardware, or to the network LEDPlayr is on:

- **Radio isn't protected by the key.** If the radio between buttons and a receiver isn't
  encrypted, someone nearby can copy a key from the messages they hear. Encrypting or
  pairing the radio is up to the receiver's and buttons' firmware.
- **HTTP is plain.** Keys sent over HTTP can be read by anyone who can watch the network.
- **LEDPlayr's other pages and API have no login.** Anyone who can reach LEDPlayr can
  start and stop shows without a button.

## Examples

A visitor presses button 3, which plays a playlist. The first press is lost on the way,
so the button resends it:

```text
button → {"v":1,"button":3,"key":"Vb7Qk2mXz9RtLp4Hs1NcWe","type":"press","seq":17}
         (no answer within a second)
button → {"v":1,"button":3,"key":"Vb7Qk2mXz9RtLp4Hs1NcWe","type":"press","seq":17}
LEDPlayr → {"v":1,"button":3,"type":"ack","seq":17,"done":true}
```

Had the first press arrived and only its acknowledgement been lost, the resend would get
`"done":false`, and the playlist would still only have started once.

A long press, with nothing set for long presses:

```text
button → {"v":1,"button":3,"key":"Vb7Qk2mXz9RtLp4Hs1NcWe","type":"press","kind":"long","seq":18}
LEDPlayr → {"v":1,"button":3,"type":"ack","seq":18,"done":false}
```

A new button, flashed with an old key:

```text
button → {"v":1,"button":5,"key":"OldKeyOldKeyOldKeyOldK","type":"press","seq":0}
LEDPlayr → {"v":1,"button":5,"type":"ack","seq":0,"done":false,"error":"unknown"}
```

A status report, with the battery getting low:

```text
button → {"v":1,"button":3,"key":"Vb7Qk2mXz9RtLp4Hs1NcWe","type":"status","battery":12,"error":"Battery low"}
```
