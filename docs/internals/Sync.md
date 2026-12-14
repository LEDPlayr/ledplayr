# Syncing

Syncing copies things between two LEDPlayrs. It's built on four rules:

1. **Copy, don't merge.** Each thing comes whole from one side or the other.
2. **Compare before copying.** Nothing changes until the user has seen the differences
   and chosen.
3. **Public API only.** Sync is a client of the other LEDPlayr, like the browser or the
   importer.
4. **Works offline.** The two LEDPlayrs only need to reach each other.

## Who talks to whom

The browser asks its own LEDPlayr, which talks to the other, using `ledplayr-client`. So
there are no cross-origin problems, and it works when the browser can't reach the other
LEDPlayr itself.

Both sides are reached through their API, this one included, over loopback
(`copy::local_server`). So a pulled layout is validated exactly as one saved in the
editor is, and a pushed mesh is uploaded exactly as one from the browser is. There's no
second way in that could skip a check.

An address without a port gets 3000 (`normalise_address`).

## Versions

Both sides must run exactly the same version: the git version they were built from
(`sync::version`). Features aren't tracked separately, so there's no such thing as
partly compatible. Comparing and copying both check first, and refuse with a message
naming both versions.

## The manifest

`GET /api/sync/manifest` lists everything an LEDPlayr has, in one request
(`sync::manifest`):

```rust
pub struct SyncItem {
    pub kind: SyncKind,                // layout, mesh, scene, audio, picture, project,
                                       // sequence, playlist, schedule, button
    pub name: String,
    pub hash: String,
    pub modified: Option<String>,      // only for things that are all file
    pub needs: Vec<SyncRef>,           // what it uses, by kind and name
}
```

The hash is FNV-1a 64, as the layout's fingerprint uses, of what a thing *is*, not where
it's kept. Database IDs are left out, as they're different on each side: a schedule
names its playlist rather than its ID, and a button is its ID, name, key, receiver and
actions, but not its battery or when it was heard. The layout leaves out its revision. A
sequence includes its file, audio, project, channel map and both fingerprints, the
layout's and the project's.

Hashing every file each time would be slow on a Pi, so file hashes are kept in memory by
path, length and modified time, and a file is only read again once it's changed.

`GET /api/sync/compare?with=<address>` fetches the other's manifest, and compares the
two by kind, then name: each thing is the same, different, only here or only there.
Hashes are compared, not revisions or times, because each LEDPlayr counts its own
revisions, and copying a file changes its time.

## Copying

`POST /api/sync/copy` takes the other's address, a direction and the things to copy
(`sync/copy.rs`). It copies them in the order the comparison lists them, so the layout
goes before anything that uses it, and playlists before schedules. One that fails doesn't
stop the rest, and the reply says which did.

| Kind | How it's copied |
|---|---|
| Layout | Saved whole, taking the revision of the one it replaces |
| Mesh | Its file uploaded, then its placement |
| Camera | Saved by name |
| Audio | Its file uploaded |
| Picture | Its description, sheets and original, saved whole |
| Project | Saved as it is |
| Sequence | Its file uploaded with its channel map, audio, project and fingerprints, so it plays the same even if the layouts differ |
| Playlist | Saved, naming its sequences, which must be there first |
| Schedule | Matched to its playlist by name, as IDs differ |
| Button | What it's called, its key, receiver and actions, saved to the same ID |

A sequence that's playing on the receiving side isn't replaced: the upload refuses it,
as it would from the browser.

### Needs

Each thing says what it needs, and copying offers to copy those too if the other side
doesn't have them, or has them differently:

- a schedule needs its playlist, and a playlist its sequences,
- a sequence needs its audio and the layout,
- a project needs the layout, and the audio, pictures and cameras it uses,
- a button needs the playlists and sequences it plays.

A layout that's only different, not missing, starts unticked, as the other side's may
have fixes worth keeping.

### The layout is never merged

Projects refer to models by ID. If both sides start from the same layout, copied rather
than built twice, the IDs match on both, and projects work on either. Merging two
layouts would mean matching models that were made separately, which can't be done
reliably, so the layout is only ever copied whole.

The Sync page warns when the layouts differ: a project's layers may be aimed at models
the other side doesn't have. A sequence carries its own channel map, so it still plays as
it was baked, though it shows as out of date. See [The layout model](Layout.md).

### What isn't synced

Things that belong to one machine: its time and time zone, Bluetooth, audio output and
the config file, including receivers. A button's battery, error and when it was last
heard are also left behind, as they're about the button's link to that LEDPlayr.
