# The player

The player plays sequences to controllers, and decides what to play from the schedules.
It's in `src/player.rs`, with the schedule rules in `src/schedule.rs`.

## One thing at a time

The player does one thing at a time, each a `PlayerState`:

| State | |
|---|---|
| `Schedule` | Follow the schedules |
| `Playlist(name)` | Play a playlist |
| `Sequence(name)` | Play a sequence once |
| `Test(tests)` | Run tests from the Test Lights page |
| `Stop` | Stop |

Two tasks run it. `player::controller` takes requests from the API and buttons, over a
channel, and passes them on, sending `Stop` first so what's running ends before the next
thing starts. `player::start_scheduler` waits for a state and runs it until it finishes
or is stopped. Then the player is stopped, until it's asked for something else. If
`auto_start` is on, the controller asks for `Schedule` as LEDPlayr starts.

So playing a sequence by hand stops the scheduler, and it stays stopped afterwards. The
Dashboard says so if a show should be on (see [What needs attention](#what-needs-attention)).

## Following the schedules

While following the schedules, the player checks every 10 seconds for a schedule that's
on now: enabled, on today's day of the week, between its dates, and between its start and
end time. The end must be after the start on the same day, so a schedule can't run past
midnight. If more than one is on, the one that started first plays, or the first by name
if they started together. `schedule::on_now` has these rules, and the Dashboard uses it
too, so they always agree.

It plays the schedule's playlist until the playlist ends, or the schedule's end time,
which stops it part way through a sequence if need be. Then it goes back to checking.
Each showing (a schedule on one day) starts once: `schedule::to_start` skips the one the
player last started. So a playlist that doesn't repeat plays once, and the lights stay
dark until the next showing.

Times are on the machine's own clock, in its time zone, so a show at 17:00 is at 17:00
whether or not the clocks have changed. `schedule::upcoming` uses the same rules to say
what's next on the Dashboard.

## Playing a show

A playlist, a scheduled one or a single sequence are all a `Show`: a list of sequences,
each marked to play once, a number of times in a row, or to repeat, and whether to go round the list forever or a
number of times.

- A sequence that plays once, or a number of times, moves on to the next when it has.
  Each time round it plays from the start, with its audio from the start.
- A sequence that repeats plays again until the show is stopped or its schedule ends, so
  nothing after it plays.
- After the last sequence, the show goes round again if it repeats or has more times to
  go.

For each sequence, `LoadedSequence::load`:

1. Reads its FSEQ file, and checks it's one the player can play: version 2, compressed
   with zstd, not sparse, and not empty.
2. Finds its channel map: its own, if it was baked or synced, or the layout's
   `imported_channel_map` if it was imported. It must have at least as many channels as
   the map needs.
3. Works out a `ControllerPlan` for each controller, saying which channels of a frame go
   where. See [The layout model](Layout.md).
4. Finds its audio, and the output to play it on.

Then it starts the audio, and sends a frame every frame time, using a Tokio interval.
Each frame is decompressed from the file as it's needed, made into each controller's data
by its plan, and sent. The last frame is shown for as long as the others before the next
sequence starts.

Audio plays through `rodio`. A show opens its output once, as its first sequence with
audio starts, and keeps it open until the show ends (`ShowAudio` in `audio.rs`). Each
sequence's audio is added to that output, and stopped however the sequence ends. Opening
the output for every sequence left a gap between them: about 40ms on a laptop, and longer
on a Bluetooth speaker, which can sleep when its output's closed. If the output can't be
opened, the log says why, and the show plays without sound.

## Sending to controllers

When the player starts anything, it reads the layout and opens a DDP connection to every
enabled controller (`Outputs::start`). Each connection binds its own local UDP port,
from 4048 up, and sends to port 4048 on the controller. Each controller has its own task
and a channel one frame deep, so a slow controller can't hold up the others.

The layout is read once each time the player starts something. A layout saved while a
show is playing is used from the next time it starts.

UDP doesn't say whether anything received a packet. So a controller is only reported as
unreachable when a send fails, such as when there's no route to it, or when its port
can't be opened. Only changes are logged, as there can be 40 frames a second, and the
first send to each is always reported, so the Dashboard is up to date.

## Tests

Tests are made on the server (`run_test`), not baked, so they can be changed while
they're running. Each test is a pattern on a model, submodel or group, and later tests are
drawn over earlier ones where they overlap. A group is tested as one string of lights, in
the group's order.

The tested models are packed into a frame, the patterns are drawn into it each step, and
it's sent through the same plans as a sequence. Patterns are only for models with three
channels a light.

Patterns are gradients from the `colorgrad` crate. The web app fetches the same
gradients from `POST /api/pattern`, so the Test Lights preview matches the real lights.

## What needs attention

`src/attention.rs` works out what will stop the show playing as it should, for the
Dashboard. It's a pure function of `Facts`, so it's tested without a database or a
network:

| Kind | When |
|---|---|
| `SchedulerStopped` | A schedule should be on, but the scheduler isn't running |
| `NoLayout` | There's no layout |
| `Unreachable` | A controller couldn't be sent to, the last time the player tried |
| `ControllerOff` | A controller that's turned off has lights wired to it |
| `Unwired` | Lights aren't wired to any controller |
| `EmptyPlaylist` | A playlist that a schedule that's turned on will play, now or later, has nothing in it to play |
| `OutOfDate` | A baked sequence's layout fingerprint isn't the layout's |
| `ProjectChanged` | A scheduled sequence's project fingerprint isn't its project's, as it was last saved: the show plays an older version. Projects and sequences from before fingerprints were kept are never said to have changed. |
| `MissingFile` | A sequence's file, or its audio, is missing |
| `LowBattery` | A button's battery is below 20% |
| `ReceiverClosed` | A receiver's port isn't open |
| `ButtonQuiet` | A button that has been heard from hasn't been for 15 minutes. Buttons report at least every 5 minutes. |
| `ReceiverGone` | Buttons belong to a receiver that isn't in the config |

Each comes with a message and a link to the page where it's put right. See
[Troubleshooting](../guide/Troubleshooting.md) for what each message says.
