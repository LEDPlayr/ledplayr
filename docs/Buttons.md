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
- **What a button does is set in the UI.** Messages can't change it. It's kept in the
  database and synced between LEDPlayrs like the rest.
- **The sample button code lives outside this repo.** The protocol document is the
  contract that code follows.

## The protocol (draft)

The protocol gets its own document, `docs/ButtonProtocol.md`, so it can be linked from the
button code's repo. This is a draft of what it would say.

**Framing:** UTF-8 JSON, one object per line, ending in `\n`, at most 1 KB a line. Serial
runs at 9600 baud unless the config says otherwise. Over HTTP, the same object is sent with
`POST /api/buttons/message`.

**Every message:**

| Field | Type | |
|---|---|---|
| `v` | number | The protocol version, `1`. |
| `button` | number | Which button, from 1 to 65535. It's chosen by whoever sets up the hardware, such as with DIP switches or in the firmware. |
| `type` | string | `press` or `status`. |

**A press:** `{"v":1,"button":3,"type":"press","kind":"short","seq":17}`

- `kind` is `short`, `double` or `long`, and is `short` if it's left out. The button
  decides which, from how it was pressed.
- `seq` is a number the button increases with each press, from 0, going back to 0 after
  65535. A press with the same `seq` as the button's last one, within 10 seconds, is a
  resend: it's acknowledged again but not done again. So a button can keep sending a
  press until it's acknowledged.

**A status report:** `{"v":1,"button":3,"type":"status","battery":87,"error":""}`

- `battery` is optional: the percentage left, from 0 to 100.
- `error` is optional: what's wrong, or empty when nothing is. It's shown on the Buttons
  page until a status without one arrives.
- Buttons should send one now and then, every few minutes for example, so the page can
  show when each was last heard from.

**Acknowledgements:** LEDPlayr answers every press it understood, resends included:

`{"v":1,"button":3,"type":"ack","seq":17,"done":true}`

- `done` is whether it did something. It's `false` when the button, or that kind of
  press, has no action, or when the press was a resend, in which case it was done the
  first time.
- On serial, the ack is written back down the same port as a line, so a receiver can pass
  it on to the button. Over HTTP, it's the response's body.
- A button should resend a press that isn't acknowledged within a second or so, a few
  times, with the same `seq`.
- Status reports aren't acknowledged. Over HTTP, the response's status code says whether
  one was understood.

**What LEDPlayr does with a message:**

- A line it can't read, or a field of the wrong type, is logged and skipped. It never
  stops the listener.
- A serial port that fails, or that isn't there yet, is opened again every few seconds.
- A message from a button it hasn't seen adds the button, with no action, so it appears on
  the Buttons page ready to be set up. A press from it does nothing until then.
- Unknown fields are ignored, so later versions can add to messages.

## The config

`[[buttons]]` becomes a list of serial ports, not of buttons:

```toml
[[buttons]]
device = "/dev/ttyUSB0"
baudrate = 9600 # Optional
```

Buttons on WiFi need no config.

## Milestones

### Milestone 1 — The protocol

**Goal:** A written contract that button code can be built against.

1. Write `docs/ButtonProtocol.md` from the draft above, with examples of each message.
2. Link it from the README.

**Success criteria:**

- Someone could write button firmware from it alone, without reading LEDPlayr's code.
- The open questions below are answered.

### Milestone 2 — LEDPlayr speaks it

**Goal:** Presses and status arrive by serial or HTTP, and do the right thing.

1. Parse version 1 messages from serial and from `POST /api/buttons/message`.
2. Fire the action for the kind of press, on a press only, and acknowledge every press,
   doing resent ones only once.
3. Keep the last status, the time a button was last heard from, and the time it was last
   pressed. Last heard from replaces the old `last` field.
4. Add unknown buttons when they're first heard from.
5. Log and skip bad lines, and open failed ports again.
6. Drop the old fields from the database and the API, and keep an action for each kind of
   press, with the current action becoming the short press's.

**Success criteria:**

- Tests feed a serial listener good lines, bad lines, a resent press and a button it
  hasn't seen. Each does what the protocol says, and the listener keeps going.
- Unplugging and replugging a USB serial receiver doesn't stop LEDPlayr, and presses work
  again afterwards.
- A status report, or anything else that isn't `press`, never fires an action.
- A press gets an ack on the same port, and a resent one gets another ack without
  playing twice. A double press does its own action, or nothing if it has none.

### Milestone 3 — The Buttons page

**Goal:** Set buttons up, and see how they are, from the UI.

1. List each button with its name, what it does, when it was last heard from, its battery,
   and any error, with old ones marked.
2. Name a button, and choose what each kind of press does: a sequence or playlist (as the
   home page's play chooser does), the schedule, stop, or nothing.
3. A button for each kind of press that does its action, to try it without the hardware.
4. Delete a button, and add one by hand before its hardware has spoken.
5. Update by itself, so a press or status shows up without refreshing.

**Success criteria:**

- Pressing an unknown button makes it appear, and once its action is set, the next press
  plays it.
- Every action can be set and tried from the page, on a phone too.
- A button set up on one LEDPlayr arrives on another through Sync, with its name and
  action.

## Open questions

- **More actions:** as well as playing a sequence or playlist, the schedule and stop, a
  button might want "play or stop", so one button starts and stops a show, or "next in
  the playlist". Worth adding while the page is being redone?
- **Security:** anyone on the network can send `POST /api/buttons/message`, as they can use
  the rest of the API. That seems fine for now.

## Not in this plan

- The sample button code. That's yours, outside this repo.
- A button doing something different depending on what's playing.
- Fixing `[bluetooth]` in the config, which is parsed but never used.
