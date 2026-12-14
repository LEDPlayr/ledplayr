//! What one LEDPlayr has, so it can be compared with another's.
//!
//! Each thing gets a hash of what it is: the same thing on two LEDPlayrs has the same
//! hash, whatever its database ID or when it was saved.

use std::{
    collections::HashMap,
    fs::File,
    io::{BufReader, Read},
    path::{Path, PathBuf},
    sync::{Arc, LazyLock},
    time::SystemTime,
};

use anyhow::{Context, Result};
use chrono::{DateTime, Local};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use utoipa::ToSchema;

pub mod copy;

use crate::{
    built_info,
    config::Config,
    db,
    db::models::{Action, PressKind},
    state::State,
    storage,
    storage::StorageType,
};

/// The kinds of thing that can be synced, in the order they're shown
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, ToSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum SyncKind {
    Layout,
    Mesh,
    Scene,
    Audio,
    Picture,
    Project,
    Sequence,
    Playlist,
    Schedule,
    Button,
}

/// One thing, by its kind and name
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, ToSchema)]
pub struct SyncRef {
    pub kind: SyncKind,
    pub name: String,
}

impl SyncRef {
    fn new(kind: SyncKind, name: impl Into<String>) -> Self {
        Self {
            kind,
            name: name.into(),
        }
    }
}

/// One thing, and a hash of what it is
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct SyncItem {
    pub kind: SyncKind,
    pub name: String,
    pub hash: String,
    /// When it last changed, if that's known. Only things that are all file, with
    /// nothing in the database, know.
    pub modified: Option<String>,
    /// What it uses, such as a sequence's audio
    #[serde(default)]
    pub needs: Vec<SyncRef>,
}

/// Everything an LEDPlayr has
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct SyncManifest {
    pub version: String,
    pub items: Vec<SyncItem>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Difference {
    Same,
    Different,
    OnlyHere,
    OnlyThere,
}

/// One thing, as it is on each side
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct Compared {
    pub kind: SyncKind,
    pub name: String,
    pub difference: Difference,
    pub here_modified: Option<String>,
    pub there_modified: Option<String>,
    /// What it uses here, and there. Copying it offers to copy these too.
    pub here_needs: Vec<SyncRef>,
    pub there_needs: Vec<SyncRef>,
}

/// How this LEDPlayr differs from another
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct Comparison {
    /// The other LEDPlayr, as `host:port`
    pub address: String,
    pub version: String,
    pub items: Vec<Compared>,
}

/// This LEDPlayr's version. Two can only sync if theirs are the same.
pub fn version() -> String {
    built_info::GIT_VERSION
        .unwrap_or(built_info::PKG_VERSION)
        .to_string()
}

/// Compares what's here with what's there, by kind and then name
pub fn compare(here: &[SyncItem], there: &[SyncItem]) -> Vec<Compared> {
    let key = |i: &SyncItem| (i.kind, i.name.clone());
    let there_by_key: HashMap<_, _> = there.iter().map(|i| (key(i), i)).collect();
    let here_by_key: HashMap<_, _> = here.iter().map(|i| (key(i), i)).collect();

    let mut items: Vec<Compared> = here
        .iter()
        .map(|h| {
            let t = there_by_key.get(&key(h));
            Compared {
                kind: h.kind,
                name: h.name.clone(),
                difference: match t {
                    None => Difference::OnlyHere,
                    Some(t) if t.hash == h.hash => Difference::Same,
                    Some(_) => Difference::Different,
                },
                here_modified: h.modified.clone(),
                there_modified: t.and_then(|t| t.modified.clone()),
                here_needs: h.needs.clone(),
                there_needs: t.map(|t| t.needs.clone()).unwrap_or_default(),
            }
        })
        .chain(
            there
                .iter()
                .filter(|t| !here_by_key.contains_key(&key(t)))
                .map(|t| Compared {
                    kind: t.kind,
                    name: t.name.clone(),
                    difference: Difference::OnlyThere,
                    here_modified: None,
                    there_modified: t.modified.clone(),
                    here_needs: Vec::new(),
                    there_needs: t.needs.clone(),
                }),
        )
        .collect();
    items.sort_by(|a, b| (a.kind, &a.name).cmp(&(b.kind, &b.name)));
    items
}

/// Turns what someone typed into `http://host:port`. The port is 3000 if they didn't
/// give one, as that's LEDPlayr's.
pub fn normalise_address(address: &str) -> Result<String, String> {
    let address = address.trim();
    let host = address
        .strip_prefix("http://")
        .unwrap_or(address)
        .trim_end_matches('/');
    if host.is_empty() {
        return Err("Type the other LEDPlayr's address, like 192.168.1.20".into());
    }
    if host.contains("://") || host.contains('/') || host.contains(char::is_whitespace) {
        return Err(format!(
            "{address} isn't an address. It should look like 192.168.1.20 or ledplayr.local:3000"
        ));
    }
    let has_port = host
        .rsplit_once(':')
        .is_some_and(|(_, p)| p.parse::<u16>().is_ok());
    Ok(if has_port {
        format!("http://{host}")
    } else {
        format!("http://{host}:3000")
    })
}

/// FNV-1a 64, as the layout's fingerprint uses
#[derive(Clone, Copy)]
struct Fnv(u64);

impl Fnv {
    fn new() -> Self {
        Self(0xcbf2_9ce4_8422_2325)
    }

    fn write(&mut self, bytes: &[u8]) {
        for b in bytes {
            self.0 = (self.0 ^ u64::from(*b)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    }

    fn finish(self) -> String {
        format!("{:016x}", self.0)
    }
}

fn hash_json(value: &Value) -> String {
    let mut h = Fnv::new();
    h.write(&serde_json::to_vec(value).expect("JSON values can always be serialized"));
    h.finish()
}

/// A file's length and modified time, and its hash
type Hashed = (u64, SystemTime, String);

/// File hashes, by path, length and modified time, so a file's only read again once
/// it's changed
static FILE_HASHES: LazyLock<Mutex<HashMap<PathBuf, Hashed>>> = LazyLock::new(Default::default);

/// A hash of a file's bytes, and when it was last changed
fn hash_file(path: &Path) -> Result<(String, SystemTime)> {
    let meta = std::fs::metadata(path).with_context(|| format!("Couldn't read {path:?}"))?;
    let modified = meta.modified()?;
    if let Some((len, when, hash)) = FILE_HASHES.lock().get(path) {
        if *len == meta.len() && *when == modified {
            return Ok((hash.clone(), modified));
        }
    }

    let mut reader = BufReader::with_capacity(
        1 << 20,
        File::open(path).with_context(|| format!("Couldn't read {path:?}"))?,
    );
    let mut h = Fnv::new();
    let mut buf = vec![0; 1 << 20];
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.write(&buf[..n]);
    }
    let hash = h.finish();
    FILE_HASHES
        .lock()
        .insert(path.to_owned(), (meta.len(), modified, hash.clone()));
    Ok((hash, modified))
}

fn timestamp(t: SystemTime) -> String {
    DateTime::<Local>::from(t).to_rfc3339()
}

/// The files in a folder that aren't hidden, by name
fn files_in(dir: &Path) -> Result<Vec<String>> {
    let mut names = Vec::new();
    match std::fs::read_dir(dir) {
        Ok(entries) => {
            for entry in entries {
                let entry = entry?;
                if !entry.file_type()?.is_file() {
                    continue;
                }
                if let Some(name) = entry.file_name().to_str() {
                    if !name.starts_with('.') {
                        names.push(name.to_string());
                    }
                }
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e).with_context(|| format!("Couldn't read {dir:?}")),
    }
    names.sort();
    Ok(names)
}

/// What the database says, read while holding the lock
struct Rows {
    storage: PathBuf,
    layout: Option<SyncItem>,
    meshes: HashMap<String, Value>,
    sequences: HashMap<String, (Value, Vec<SyncRef>)>,
    others: Vec<(SyncKind, String, Value, Vec<SyncRef>)>,
}

fn read_rows(state: &Arc<Mutex<State>>) -> Result<Rows> {
    let mut state = state.lock();
    let storage = PathBuf::from(&state.cfg.storage);
    let layout = layout_item(&state.cfg)?;
    let conn = &mut state.db_conn;

    let meshes = db::get_meshes(conn)?
        .into_iter()
        .map(|m| {
            let row = json!([
                m.scale_x, m.scale_y, m.scale_z, m.pos_x, m.pos_y, m.pos_z, m.rot_x, m.rot_y,
                m.rot_z, m.gamma
            ]);
            (m.name, row)
        })
        .collect();

    // A sequence without a channel map of its own uses the imported layout's, as the
    // player does, so it's the same as one that has that map
    let imported_map = storage::read_layout(&state.cfg)?
        .and_then(|l| l.imported_channel_map)
        .map(|m| m.id());
    let conn = &mut state.db_conn;
    let sequences = db::get_sequences(conn)?
        .into_iter()
        .map(|s| {
            let row = json!({
                "audio_track": s.audio_track,
                "source_project": s.source_project,
                "channel_map_id": s.channel_map_id.or_else(|| imported_map.clone()),
                "layout_fingerprint": s.layout_fingerprint,
                "project_fingerprint": s.project_fingerprint,
            });
            // The layout has the controllers it plays on
            let needs = std::iter::once(SyncRef::new(SyncKind::Layout, "Layout"))
                .chain(
                    s.audio_track
                        .iter()
                        .map(|a| SyncRef::new(SyncKind::Audio, a)),
                )
                .collect();
            (s.name, (row, needs))
        })
        .collect();

    let mut others = Vec::new();
    for s in db::get_scenes(conn)? {
        let row = json!([
            s.cam_pos_x,
            s.cam_pos_y,
            s.cam_pos_z,
            s.cam_rot_x,
            s.cam_rot_y,
            s.cam_rot_z,
            s.cam_zoom,
            s.ctrl_x,
            s.ctrl_y,
            s.ctrl_z
        ]);
        others.push((SyncKind::Scene, s.name, row, Vec::new()));
    }

    let playlists = db::get_playlists(conn)?;
    let playlist_names: HashMap<i32, String> =
        playlists.iter().map(|p| (p.id, p.name.clone())).collect();
    for p in playlists {
        let Some((p, entries)) = db::get_playlist(conn, &p.name)? else {
            continue;
        };
        let needs = entries
            .iter()
            .map(|e| SyncRef::new(SyncKind::Sequence, &e.sequence.name))
            .collect();
        let entries: Vec<_> = entries
            .iter()
            .map(|e| json!([e.sequence.name, e.enabled, e.play_once, e.times]))
            .collect();
        let row = json!({
            "description": p.description,
            "repeat": p.repeat,
            "loop_count": p.loop_count,
            "entries": entries,
        });
        others.push((SyncKind::Playlist, p.name, row, needs));
    }

    for s in db::get_schedules(conn)? {
        let row = json!({
            "playlist": playlist_names.get(&s.playlist_id),
            "enabled": s.enabled,
            "dates": [s.start_date, s.end_date],
            "times": [s.start_time, s.end_time],
            "days": [s.monday, s.tuesday, s.wednesday, s.thursday, s.friday, s.saturday, s.sunday],
        });
        let needs = playlist_names
            .get(&s.playlist_id)
            .map(|p| SyncRef::new(SyncKind::Playlist, p))
            .into_iter()
            .collect();
        others.push((SyncKind::Schedule, s.name, row, needs));
    }

    for b in db::get_buttons(conn)? {
        // Its settings and key, but not how it is, which changes as it's used
        let row = json!([
            b.name,
            b.key,
            b.receiver,
            [b.short_action, b.short_target],
            [b.double_action, b.double_target],
            [b.long_action, b.long_target],
        ]);
        let needs = [PressKind::Short, PressKind::Double, PressKind::Long]
            .into_iter()
            .filter_map(|kind| match b.action(kind) {
                (Action::Playlist, target) => Some(SyncRef::new(SyncKind::Playlist, target)),
                (Action::Sequence, target) => Some(SyncRef::new(SyncKind::Sequence, target)),
                _ => None,
            })
            .collect();
        others.push((SyncKind::Button, b.id.to_string(), row, needs));
    }

    Ok(Rows {
        storage,
        layout,
        meshes,
        sequences,
        others,
    })
}

fn layout_item(cfg: &Config) -> Result<Option<SyncItem>> {
    let Some(mut layout) = storage::read_layout(cfg)? else {
        return Ok(None);
    };
    // Saving bumps the revision, so it says nothing about what the layout is
    layout.revision = 0;
    let modified = std::fs::metadata(storage::layout_path(cfg))
        .and_then(|m| m.modified())
        .ok()
        .map(timestamp);
    Ok(Some(SyncItem {
        kind: SyncKind::Layout,
        name: "Layout".into(),
        hash: hash_json(&serde_json::to_value(&layout)?),
        modified,
        needs: Vec::new(),
    }))
}

/// The layout, audio, pictures and cameras a sequence-editor project uses
fn project_needs(project: &Value) -> Vec<SyncRef> {
    // Its layers target the layout's models
    let mut needs = vec![SyncRef::new(SyncKind::Layout, "Layout")];
    if let Some(clips) = project["audio_clips"].as_array() {
        for clip in clips {
            if let Some(file) = clip["file"].as_str() {
                needs.push(SyncRef::new(SyncKind::Audio, file));
            }
        }
    } else if let Some(track) = project["audio_track"].as_str() {
        needs.push(SyncRef::new(SyncKind::Audio, track));
    }
    for layer in project["layers"].as_array().into_iter().flatten() {
        for clip in layer["clips"].as_array().into_iter().flatten() {
            let effect = &clip["effect"];
            if let Some(picture) = effect["params"]["picture"].as_str() {
                needs.push(SyncRef::new(SyncKind::Picture, picture));
            }
            if let Some(scene) = effect["projection_scene"].as_str() {
                needs.push(SyncRef::new(SyncKind::Scene, scene));
            }
        }
    }
    needs.sort();
    needs.dedup();
    needs
}

/// Everything this LEDPlayr has. Reads every file the first time, so call it from a
/// blocking task.
pub fn manifest(state: &Arc<Mutex<State>>) -> Result<SyncManifest> {
    let Rows {
        storage,
        layout,
        meshes,
        sequences,
        others,
    } = read_rows(state)?;
    let dir = |st: StorageType| storage.join(st.to_string());

    let mut items = Vec::new();

    items.extend(layout);

    let meshes: HashMap<_, _> = meshes
        .into_iter()
        .map(|(name, row)| (name, (row, Vec::new())))
        .collect();

    // Files, along with what the database says about them
    for (kind, st, rows) in [
        (SyncKind::Mesh, StorageType::Meshes, Some(&meshes)),
        (SyncKind::Sequence, StorageType::Sequences, Some(&sequences)),
        (SyncKind::Project, StorageType::Projects, None),
        (SyncKind::Audio, StorageType::Media, None),
    ] {
        let dir = dir(st);
        for name in files_in(&dir)? {
            let path = dir.join(&name);
            let (file, modified) = hash_file(&path)?;
            let (row, needs) = match rows.and_then(|r| r.get(&name)) {
                Some((row, needs)) => (Some(row.clone()), needs.clone()),
                None => (None, Vec::new()),
            };
            let needs = if kind == SyncKind::Project {
                std::fs::read(&path)
                    .ok()
                    .and_then(|data| serde_json::from_slice(&data).ok())
                    .map(|project| project_needs(&project))
                    .unwrap_or_default()
            } else {
                needs
            };
            items.push(SyncItem {
                kind,
                hash: hash_json(&json!([file, row])),
                name,
                // Changing what the database says, such as a sequence's audio, doesn't
                // change the file's time, so it can't say which side changed last
                modified: rows.is_none().then(|| timestamp(modified)),
                needs,
            });
        }
    }

    // A picture is a folder of files
    let pictures = dir(StorageType::Pictures);
    if let Ok(entries) = std::fs::read_dir(&pictures) {
        let mut folders = Vec::new();
        for entry in entries {
            let entry = entry?;
            if let Some(name) = entry.file_name().to_str() {
                if entry.file_type()?.is_dir() && !name.starts_with('.') {
                    folders.push(name.to_string());
                }
            }
        }
        for name in folders {
            let folder = pictures.join(&name);
            let mut files = Vec::new();
            let mut latest = None;
            for file in files_in(&folder)? {
                let (hash, modified) = hash_file(&folder.join(&file))?;
                latest = latest.max(Some(modified));
                files.push(json!([file, hash]));
            }
            items.push(SyncItem {
                kind: SyncKind::Picture,
                name,
                hash: hash_json(&Value::Array(files)),
                modified: latest.map(timestamp),
                needs: Vec::new(),
            });
        }
    }

    for (kind, name, row, needs) in others {
        items.push(SyncItem {
            kind,
            name,
            hash: hash_json(&row),
            modified: None,
            needs,
        });
    }

    items.sort_by(|a, b| (a.kind, &a.name).cmp(&(b.kind, &b.name)));
    Ok(SyncManifest {
        version: version(),
        items,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(kind: SyncKind, name: &str, hash: &str) -> SyncItem {
        SyncItem {
            kind,
            name: name.into(),
            hash: hash.into(),
            modified: Some(format!("{name}-{hash}")),
            needs: Vec::new(),
        }
    }

    fn differences(c: &[Compared]) -> Vec<(SyncKind, &str, Difference)> {
        c.iter()
            .map(|c| (c.kind, c.name.as_str(), c.difference))
            .collect()
    }

    #[test]
    fn the_same_things_are_the_same() {
        let here = [
            item(SyncKind::Layout, "Layout", "a"),
            item(SyncKind::Audio, "x.mp3", "b"),
        ];
        let c = compare(&here, &here);
        assert!(c.iter().all(|c| c.difference == Difference::Same));
        assert_eq!(c.len(), 2);
    }

    #[test]
    fn finds_whats_different_and_only_on_one_side() {
        let here = [
            item(SyncKind::Sequence, "b.fseq", "1"),
            item(SyncKind::Sequence, "a.fseq", "1"),
            item(SyncKind::Layout, "Layout", "new"),
        ];
        let there = [
            item(SyncKind::Layout, "Layout", "old"),
            item(SyncKind::Sequence, "a.fseq", "1"),
            item(SyncKind::Sequence, "c.fseq", "1"),
        ];
        let c = compare(&here, &there);
        assert_eq!(
            differences(&c),
            [
                (SyncKind::Layout, "Layout", Difference::Different),
                (SyncKind::Sequence, "a.fseq", Difference::Same),
                (SyncKind::Sequence, "b.fseq", Difference::OnlyHere),
                (SyncKind::Sequence, "c.fseq", Difference::OnlyThere),
            ]
        );
        assert_eq!(c[0].here_modified.as_deref(), Some("Layout-new"));
        assert_eq!(c[0].there_modified.as_deref(), Some("Layout-old"));
        assert_eq!(c[2].there_modified, None);
        assert_eq!(c[3].here_modified, None);
    }

    #[test]
    fn the_same_name_of_a_different_kind_is_a_different_thing() {
        let here = [item(SyncKind::Playlist, "Show", "1")];
        let there = [item(SyncKind::Schedule, "Show", "1")];
        assert_eq!(
            differences(&compare(&here, &there)),
            [
                (SyncKind::Playlist, "Show", Difference::OnlyHere),
                (SyncKind::Schedule, "Show", Difference::OnlyThere),
            ]
        );
    }

    #[test]
    fn a_project_needs_its_audio_pictures_and_cameras() {
        let project = json!({
            "audio_clips": [{"file": "song.mp3"}, {"file": "song.mp3"}],
            "audio_track": "ignored.mp3",
            "layers": [
                {"clips": [{"effect": {"params": {"picture": "santa"}, "projection_scene": "Front"}}]},
                {"clips": [{"effect": {"params": {"color": "red"}, "projection_scene": null}}]},
            ],
        });
        assert_eq!(
            project_needs(&project),
            [
                SyncRef::new(SyncKind::Layout, "Layout"),
                SyncRef::new(SyncKind::Scene, "Front"),
                SyncRef::new(SyncKind::Audio, "song.mp3"),
                SyncRef::new(SyncKind::Picture, "santa"),
            ]
        );
        assert_eq!(
            project_needs(&json!({"audio_track": "old.mp3"})),
            [
                SyncRef::new(SyncKind::Layout, "Layout"),
                SyncRef::new(SyncKind::Audio, "old.mp3")
            ]
        );
    }

    #[test]
    fn addresses_get_a_scheme_and_port() {
        assert_eq!(
            normalise_address("192.168.1.20").unwrap(),
            "http://192.168.1.20:3000"
        );
        assert_eq!(
            normalise_address(" pi.local:8080/ ").unwrap(),
            "http://pi.local:8080"
        );
        assert_eq!(
            normalise_address("http://pi:3001").unwrap(),
            "http://pi:3001"
        );
        assert!(normalise_address("").is_err());
        assert!(normalise_address("https://pi").is_err());
        assert!(normalise_address("pi/sync").is_err());
    }

    #[test]
    fn a_file_is_hashed_again_once_it_changes() {
        let dir = std::env::temp_dir().join(format!("ledplayr-sync-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("f");
        std::fs::write(&path, b"one").unwrap();
        let (a, _) = hash_file(&path).unwrap();
        assert_eq!(hash_file(&path).unwrap().0, a);
        std::fs::write(&path, b"other").unwrap();
        let (b, _) = hash_file(&path).unwrap();
        assert_ne!(a, b);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
