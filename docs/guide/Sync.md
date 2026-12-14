# Syncing

A show is often built on one LEDPlayr and played on another: made on a laptop, then
played on a Raspberry Pi by the lights. Both are full LEDPlayrs, so a fix can be made on
either, in front of the lights or on the sofa, and copied to the other. A typical show
goes like this:

1. Build the layout on the laptop, and push it to the Pi.
2. Test it on the real lights from the Pi, and fix what's wrong there.
3. Pull the fixes back to the laptop.
4. Make sequences on the laptop.
5. Push the sequences, audio, playlists and schedules to the Pi.

## Comparing

On the Sync page, type the other LEDPlayr's address, such as `192.168.1.20` or
`ledplayr.local:3000`. Without a port, 3000 is used. Addresses you've used before are
offered again.

The page lists everything on either side, by kind, and whether it's the same on both,
different, or only on one. Things are compared by what's in them, so two copies of the
same sequence are the same however they got there. Nothing is changed until you choose
to copy something.

## Copying

**Push** copies from this LEDPlayr to the other, and **Pull** copies the other way. Choose
one thing, or several and copy them together. A copy replaces what's on the other side:
nothing is merged. Before copying, it says what will be replaced, and offers to copy
what the things you chose need, if the other side doesn't have them or has them
differently:

- A schedule needs its playlist, which needs its sequences, which need their audio.
- A project needs the audio, pictures and cameras it uses.
- A button needs the playlists and sequences it plays.
- Projects and sequences need the layout. If the other side has a layout that's only
  different, it isn't ticked to start with, as it may have been fixed over there.

| What | |
|---|---|
| The layout | Models, controllers and groups, copied whole |
| Meshes | With where they're placed |
| Cameras | |
| Audio | |
| Pictures | With their original files |
| Projects | |
| Sequences | With their audio and channel map |
| Playlists | Not the project they were baked from: the copy is an ordinary playlist |
| Schedules | |
| Buttons | What they're called, their key, receiver and actions, not their battery or when they were last heard |

The things that belong to one machine aren't synced: its time and time zone, Bluetooth
speakers, audio output, and the config file.

### The layout and sequences

The layout is copied whole, never merged. Projects refer to models by an ID that's kept
when the layout is copied, so build the layout once and copy it, rather than building it
on both. If the layouts on the two sides are different, the page warns you: a project's
layers may be aimed at models the other side doesn't have.

A sequence carries the channel map it was baked with, so it plays as it was baked even if
the layouts differ. If they do, it's shown as out of date, and can be baked again from
its project. See [Sequences](Sequences.md).

A sequence that's playing on the other side can't be replaced. Stop it first.

## When it doesn't work

- **"This LEDPlayr is version … and the one at … is …":** both must be exactly the same
  version. Upgrade them together.
- **It can't reach the other LEDPlayr:** check it's running, and that the address and
  port are right. An LEDPlayr whose `[web] bind` is `127.0.0.1` only lets its own
  machine in. Use `0.0.0.0` on both. See [Installing](Installing.md).

The LEDPlayr whose page you're using does the talking, so it's that machine that has to
reach the other, not the browser. Starting from the Pi, to push to the laptop, only works
if the laptop's LEDPlayr can be reached from the Pi.
