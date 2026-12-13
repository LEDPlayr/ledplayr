# Buttons — Plan

## Background

A button is a physical button around the show, such as one a visitor presses to start a
song. Pressing it does its action: play a sequence or playlist, go back to the schedule,
or stop.

Buttons were added quickly for one piece of hardware, and what's there now has grown
from that:

- **One serial port per button.** Each `[[buttons]]` entry in the config ties a serial
  device to a button id.
- **Any message can fire the action.** A button sends one JSON object per line, with
  `status`, `error`, `battery`, `input` and `last`, all required, and `now`, which is
  optional. Every line with `input: true` does the action, so a button that sends its
  state again fires again.
- **A message can change the action.** It can carry `action` and `action_target`, which
  overwrite what the button does.
- **Some failures are silent and one crashes the server.**
  - A message for a button that isn't in the database does nothing, without any log.
  - A serial read error crashes the server (`src/button.rs`).
  - Creating a button through the API without an action fails, because the column
    can't be empty.
- **The Buttons page only shows status.** It can't add a button, name one, or set what it
  does. `PUT /api/button/{id}/action` can set the action, but nothing in the UI calls it.
- **The protocol isn't written down anywhere,** and none of the fields say what they mean.

Buttons already sync between LEDPlayrs.

## Decisions

- **Serial and HTTP, with the same messages.** A receiver on a serial port, or a button on
  WiFi such as an ESP32, sends the same JSON. One parser handles both.
- **One serial port can carry many buttons.** A receiver relays several battery buttons,
  over radio for example, so every message names its button.
- **A press is its own message.** Status reports, such as battery or errors, never fire
  anything, so status sent again can't repeat a press.
- **Short, double and long presses.** The button decides which it was, because only it
  can time them: over radio, LEDPlayr couldn't tell a double press from a resend. Each
  can have its own action. Double and long do nothing until one is set.
- **Presses are acknowledged,** so a button or receiver knows when to stop resending.
- **Battery is a percentage.**
- **Existing buttons don't need to keep working.** There's no support for the old
  messages.
- **Buttons are added in the UI, and only there.** Adding one gives it an id and a key,
  which go into its firmware. Every message carries both, and one without the right key
  is ignored. That stops anyone on the network, or near a radio receiver, from pressing a
  button they haven't been given.
- **Receivers are in the config file,** and each can have many buttons. A receiver is a
  serial port, named in the config. On the Buttons page, each button belongs to a
  receiver, or to HTTP for buttons on WiFi, and its messages are only taken from there.
- **What a button does is set in the UI.** Messages can't change it. It's kept in the
  database and synced between LEDPlayrs like the rest.
- **The sample button code lives outside this repo.** The protocol document is the
  contract that code follows.

## The protocol

Written out in `docs/ButtonProtocol.md`, for whoever writes a button's firmware.

## Setting up

**Receivers** are in the config file, replacing `[[buttons]]`:

```toml
[[receivers]]
name = "Garden" # Required, shown on the Buttons page
device = "/dev/serial/by-id/usb-…" # Required
baudrate = 9600 # Optional, defaults to 9600
```

A port under `/dev/serial/by-id` is best, because its name doesn't change when things are
plugged in in a different order.

**Buttons** are added on the Buttons page, which shows them grouped by receiver: each
receiver from the config, whether it's open, and its buttons, then the buttons on HTTP.
Adding a button to a receiver, or to HTTP, gives it the next free id and a new key, shown
ready to copy into the firmware. The key can be shown again, or replaced if it's got out,
which stops the old one working. A button can be moved to another receiver.

A button whose receiver isn't in the config, after it's been removed or renamed, is shown
on its own, and its messages are refused until it's moved.

Buttons are synced with their keys and the name of their receiver, so a spare LEDPlayr
with a receiver of the same name works with the same buttons. Receivers aren't synced,
as they're in the config. Like everything else Sync sends, the keys go over plain HTTP.

## Milestones

### Milestone 1 — The protocol

**Goal:** A written contract that button code can be built against.

**Status:** Done. `docs/ButtonProtocol.md` settles what the draft left open: `seq` is
required, the serial line is 8N1, a press is resent after about a second up to 5 times,
status comes at least every 5 minutes and a button is marked after 15 minutes without
one, and HTTP answers `200` with the ack, `204`, `403` or `400`.

1. Write `docs/ButtonProtocol.md` from the draft, with examples of each message.

**Success criteria:**

- Someone could write button firmware from it alone, without reading LEDPlayr's code.

### Milestone 2 — LEDPlayr speaks it

**Goal:** Presses and status arrive by serial or HTTP, and do the right thing.

**Status:** Done, in `src/button.rs` and `src/web/buttons.rs`. The old buttons table is
dropped rather than converted, as old buttons have no key. Keys come from
`/dev/urandom`. The button's `PUT` adds or changes a button, with its key if one's given,
which is how Sync copies one. Tests drive a receiver over an in-memory stream with good,
bad, too long and resent lines, wrong keys and the wrong receiver, and check the port
closing ends it so it's opened again. In the browser, a fake receiver made with `socat`
passed presses on, got acks back, and kept going past a bad line.

1. Parse version 1 messages from serial and from `POST /api/buttons/message`.
2. Fire the action for the kind of press, on a press only, and acknowledge every press,
   doing resent ones only once.
3. Keep the last status, the time a button was last heard from, and the time it was last
   pressed. Last heard from replaces the old `last` field.
4. Check every message's key, and ignore ones from buttons it doesn't have, or with the
   wrong key.
5. Log and skip bad lines, and open failed ports again.
6. Read receivers from `[[receivers]]`, and keep which receiver, or HTTP, each button
   belongs to.
7. Give buttons a key, and drop the old fields from the database and the API. Keep an
   action for each kind of press, with the current action becoming the short press's.
8. Update the README: `[[receivers]]` in the config sample, and a link to the protocol.

**Success criteria:**

- Tests feed a serial listener good lines, bad lines, a resent press, a button it doesn't
  have, and a wrong key. Each does what the protocol says, and the listener keeps going.
- Unplugging and replugging a USB serial receiver doesn't stop LEDPlayr, and presses work
  again afterwards.
- A status report, or anything else that isn't `press`, never fires an action.
- A press gets an ack on the same port, and a resent one gets another ack without
  playing twice. A double press does its own action, or nothing if it has none.

### Milestone 3 — The Buttons page

**Goal:** Set buttons up, and see how they are, from the UI.

**Status:** Done. The page groups buttons
by receiver, then HTTP, then any receivers that have gone from the config, and asks every
5 seconds how they are. Adding a button keeps the dialog open to show its id and key.
Copying falls back to selecting the key, as browsers only copy on HTTPS. Trying a press
saves the dialog first, so what's tried is what's shown. Checked in the browser, on a
phone width too. The home page says what needs attention: buttons under 20% battery, buttons
heard from before but not for 15 minutes, receivers whose port isn't open, and buttons
on a receiver that's gone from the config. Pushed to a second LEDPlayr, a button arrived with its key, receiver and
actions but not its battery or when it was heard, the same key worked there, and the two
then compared the same.

1. Show each receiver from the config, and whether its port is open.
2. List each button under its receiver, or under HTTP, with its name, what it does, when
   it was last heard from, its battery, and any error. Mark ones not heard from for 15
   minutes.
3. Name a button, and choose what each kind of press does: a sequence or playlist (as the
   home page's play chooser does), the schedule, stop, or nothing.
4. A button for each kind of press that does its action, to try it without the hardware.
5. Add a button to a receiver or to HTTP, which shows its id and key to copy into the
   firmware. Show its key again, replace it, move the button to another receiver, or
   delete it.
6. Update by itself, so a press or status shows up without refreshing.

**Success criteria:**

- A button added on the page, with its id and key in the firmware, works by serial and by
  HTTP. With an old key after replacing it, its presses are refused with `unknown`.
- A receiver with several buttons passes on presses from each, and a button's message
  arriving through another receiver, or by HTTP, is refused.
- Every action can be set and tried from the page, on a phone too.
- A button set up on one LEDPlayr arrives on another through Sync, with its name, action
  key and receiver, and the same hardware works with either, given a receiver of the same
  name.

## Not in this plan

- The sample button code. That's yours, outside this repo.
- A button doing something different depending on what's playing.
- New actions, such as "play or stop" or "next in the playlist". They'd need work in the
  player and scheduler, so buttons keep the actions they have.
- Securing the rest of the API, which anyone on the network can still use.
- Pairing or encrypting the radio link, which is the firmware's job.
- Fixing `[bluetooth]` in the config, which is parsed but never used.
