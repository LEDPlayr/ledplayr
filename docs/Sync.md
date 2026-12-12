# Syncing Between LEDPlayrs — Plan

## Background

A show is likely to be built on one LEDPlayr and played on another:

1. Build the layout on a laptop, and push it to the Pi.
2. Test it on the real lights from the Pi, and fix what's wrong there.
3. Pull the fixes back to the laptop.
4. Build sequences on the laptop, offline.
5. Push the sequences, audio, playlists and schedules to the Pi.

The Pi keeps the full interface, because it's useful for testing and fixing things in
front of the lights. Splitting LEDPlayr into an editor and a headless player isn't part
of this plan.

This plan adds a **Sync** page. You type in the address of another LEDPlayr, see how the
two differ, and choose what to copy in each direction. A copy always overwrites: nothing
is merged.

## What can be synced

| Kind | Stored as | Identified by | Depends on |
|---|---|---|---|
| Layout: models, controllers, groups | `layout.json` | One per instance | Nothing |
| House | A mesh file and a database row of its scale, position and rotation | File name | Nothing |
| Cameras | Scenes, in the database | Name | Nothing |
| Projects (in the sequence editor) | Files | Name | Layout IDs, audio, cameras, pictures |
| Sequences | FSEQ file and database row, with its channel map | Name | Audio |
| Audio | Files | Name | Nothing |
| Pictures | A folder each: frames, `picture.json` and the original | Folder name | Nothing |
| Playlists | Database | Name | Sequences |
| Schedules | Database | Name | Playlists |
| Buttons | Database | The button's hardware ID | Playlists or sequences |

Settings that belong to the device aren't synced: time zone, Bluetooth and audio output.
Neither is a button's battery or state, only what it does: its action and target.

The layout is copied whole. Projects and sequences refer to models by ID, and both
instances start from the same layout, so the IDs match on both sides as long as the
layout is copied rather than rebuilt. This is why it's never merged.

## How it works

### Who talks to whom

The browser asks its own LEDPlayr, which talks to the other one. This avoids cross-origin
problems, and works when the browser can't reach the other instance itself. It does
mean the server needs an HTTP client. The importer's small client in `ledplayr-import`
is a starting point. hyper, which the server already uses through axum, also has a client.

It uses only the other instance's public API, as the importer does. Where something
can't be read or written that way, add an endpoint rather than a back door.

Either instance can start a sync, and push or pull from there. Started from the laptop,
it pushes to and pulls from the Pi. Started from the Pi, it does the same with the
laptop, which only works if the laptop's LEDPlayr can be reached from the Pi. A laptop
bound to `127.0.0.1` can't, so say that clearly when the other instance can't be
reached, rather than only reporting a connection error.

### Comparing

Before copying anything, the page shows every item, grouped by kind:

```
Layout          Different    This one changed more recently    [→ Push] [← Pull]
House           Same
Sequences
  start.fseq    Only here                                       [→ Push]
  Bluey.fseq    Different                                       [→ Push] [← Pull]
  Test.fseq     Only there                                                [← Pull]
Audio
  Bluey.mp3     Same
```

"Same" and "different" are decided by content, not by revision numbers, because each
instance counts its own revisions. The layout already has `fingerprint()`. Other kinds
need a hash, or a size and modified time, from their list endpoints.

Several items can be chosen at once, then copied together.

### Dependencies

Copying something offers to copy what it needs if the other side doesn't have it, or has
a different version:

- A schedule needs its playlists, which need their sequences, which need their audio.
- A project needs the pictures its clips show.
- A project needs the layout it was made with. If the layouts differ, say so, since its
  layers may target models the other side doesn't have.
- A sequence carries its own channel map, so it plays correctly even if the layouts
  differ. Say so anyway.

### Safety

- **Versions.** Both sides must run exactly the same version of LEDPlayr. Features
  aren't tracked separately, so there's no partial compatibility. Check the version
  first, and refuse with a message naming both versions if they differ.
- **Playing.** Don't replace a sequence while it's playing. The player already uses a
  new layout the next time it starts.
- **Overwriting.** Say what will be replaced before it happens, as the importer does.

## Guiding principles

1. **Copy, don't merge.** Each item comes entirely from one side.
2. **Compare before copying.** Nothing is changed until the user has seen the
   differences and chosen.
3. **Public API only.** Sync is a client of the other instance, like any other.
4. **Works offline.** The laptop never needs the internet, only the other instance.

Each milestone below has success criteria. Don't start the next until they're met.

---

## Milestone 1 — Compare

**Goal:** See how two instances differ, without changing either.

**Status: done.**

### Tasks
1. Check the table above against the code: every kind of data, how it's identified, and
   which endpoints read and write it. Note anything missing.
2. Add a way for list endpoints to report a content hash for each item.
3. Add the server's HTTP client, and an endpoint that compares this instance with
   another.
4. Add the Sync page, with an address box and the list of differences. Remember
   addresses that have been used.

### What was done
- The table above was corrected: the house and cameras are identified by name, not
  database ID, and cameras don't depend on the house. Storage also has an `other`
  folder, which nothing uses yet, so it isn't synced.
- Instead of a hash on every list endpoint, there's one `GET /api/sync/manifest`
  listing everything with its hash and when its file last changed. One request is
  simpler for the other side, and the list endpoints stay as they are.
- Hashes are FNV-1a 64, as the layout's fingerprint uses, of what an item *is* rather
  than where it's stored: database IDs are left out, and a schedule names its playlist.
  The layout leaves out its revision. A sequence includes its audio, project, channel
  map and layout fingerprint as well as its file. File hashes are kept until the file's
  length or modified time changes, so only the first comparison reads every file.
- The importer's HTTP client moved to its own crate, `ledplayr-client`, with connect
  and read timeouts, and the server uses it.
- `GET /api/sync/compare?with=<address>` fetches the other's manifest and compares.
  The version check uses the manifest's version rather than `/api/system`. An address
  without a port gets 3000.
- The Sync page, under System, remembers the last five addresses that worked.

### Success criteria
- Two copies of the same instance show everything as "Same".
- Changing a model on one side shows the layout as "Different" on the other.
- Neither instance changes.

---

## Milestone 2 — Layout, house and cameras

**Goal:** Push a layout to the Pi, fix it there, and pull it back.

**Status: done.**

### Tasks
1. Copy the layout in either direction, with the version check.
2. Copy meshes and scenes.

### What was done
- `POST /api/sync/copy` takes the other's address, a direction and the things to copy.
  It checks the other's version with `/api/system` first. It copies in the order the
  comparison lists them, so the layout goes before anything that uses it, and one that
  fails doesn't stop the rest.
- Both sides are reached through their public API, this one included, over loopback.
  So a pulled layout is validated just as one saved in the editor is, and a pushed
  house model is uploaded just as one from the browser is. The layout takes the
  revision of the one it replaces.
- On the Sync page, each difference has Push and Pull, where there's something to copy
  that way, and a checkbox to copy several together. A dialog says what will be
  replaced and what added before anything changes. Kinds that can't be copied yet say
  so.
- A house model's or a sequence's database row can change without its file changing,
  so for those the page doesn't say which side changed last.

### Success criteria
- After pushing and pulling, both sides show the layout as "Same".
- Projects on both sides still target the right models.
- Syncing with an instance on a different version is refused, and names both versions.
- The same works when started from either instance.

---

## Milestone 3 — Sequences, projects, audio and pictures

**Goal:** Build sequences on the laptop and play them on the Pi.

**Status: done.**

### Tasks
1. Copy audio, pictures, sequences with their channel maps and audio links, and projects.
   A picture is copied whole, as its folder.
2. Offer to copy what each one depends on.
3. Refuse to replace a sequence while it's playing.

### What was done
- Audio and house models go through `/api/upload`, projects through
  `/api/project/{name}`. A picture is copied whole: a new `GET /api/picture/{name}/files`
  lists its files, and they're saved together with `PUT /api/picture/{name}`.
- A sequence goes with what the database says about it. A new
  `GET /api/sequence/{name}/sync` gives its channel map, audio, project and layout
  fingerprint, and `/api/upload` takes them as a `sequence` field before the file. So a
  baked sequence keeps its own channel map, and isn't checked against the imported
  layout as an xLights one is.
- An upload refuses to replace the sequence that's playing.
- Sequences imported before channel maps were saved have none of their own, and play
  with the imported layout's. Sync treats them as having that map, both when it sends
  one and when it compares, or a pushed one would always look different.
- Each item in the manifest says what it needs: a sequence its audio; a project its
  audio, the pictures its clips show and the cameras they project from; a playlist its
  sequences; a schedule its playlist; a button its playlist or sequence. Copying offers
  whichever of those the other side doesn't have, or has differently, following what
  they need in turn. Each can be left out.
- Copying a project or sequence while the layouts differ, without copying the layout
  too, says so.
- The kinds are now listed, and copied, in the order they depend on each other: audio
  and pictures before projects and sequences.
- Sequences are still read whole into memory to download them, as before. Large ones
  may need streaming on a Pi.

### Success criteria
- A sequence baked on the laptop plays the same on the Pi.
- A project pulled from the Pi opens and bakes the same on the laptop.

---

## Milestone 4 — Playlists, schedules and buttons

**Goal:** The whole show can be moved.

**Status: done.**

### Tasks
1. Copy playlists, schedules and buttons, matched by name.
2. Offer to copy what each one depends on.

### What was done
- Playlists copy as they are, naming their sequences. A schedule refers to its
  playlist by database ID, which differs on each side, so it's matched by the
  playlist's name.
- A button is added when it first connects to an LEDPlayr, and its ID comes from that
  LEDPlayr's database, so only what it does is copied, to the button with the same ID
  on the other side, and only if there is one. Saving a button through its existing
  endpoint also saves its state, and a saved press plays its action, so a new
  `PUT /api/button/{id}/action` sets only what it does.
- Button IDs are per LEDPlayr, so button 1 here may not be the same device as button 1
  there. Without something that identifies the device itself, there's no better match.
- A sequence and a project also need the layout, which has the controllers. So
  pushing a schedule to an empty LEDPlayr offers everything it takes to run it. A
  layout that's there but different starts left out of what's offered, as it may have
  been fixed on that side.
- The Sync page has a "Choose all", and one for each kind. The dialog lists what will
  be replaced and added by kind.

### Success criteria
- Pushing a schedule from the laptop to an empty Pi gives a Pi that runs the show.

---

## Not in this plan

- Merging two changed layouts
- Syncing automatically, or in the background
- More than two instances at once
- **Authentication.** Anything that can reach a LEDPlayr can change it, with or without
  sync. Protect it with the network instead: bind to a local address, use a closed
  network, or a firewall.
- Syncing between different versions
