//! Copies things from one LEDPlayr to another, through each one's public API. This
//! LEDPlayr is reached the same way, over loopback, so a copy in either direction goes
//! through the same checks as an upload or a save in the UI.

use std::{
    io::{BufWriter, Write},
    net::Ipv4Addr,
};

use anyhow::{anyhow, Context, Result};
use ledplayr_client::{escape, Part, Server};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tempfile::NamedTempFile;
use utoipa::ToSchema;

use super::{SyncKind, SyncRef};
use crate::config::Config;

/// Which way to copy
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Direction {
    /// From here to the other LEDPlayr
    Push,
    /// From the other LEDPlayr to here
    Pull,
}

/// The kinds that can be copied so far
pub const COPYABLE: [SyncKind; 10] = [
    SyncKind::Layout,
    SyncKind::Mesh,
    SyncKind::Scene,
    SyncKind::Audio,
    SyncKind::Picture,
    SyncKind::Project,
    SyncKind::Sequence,
    SyncKind::Playlist,
    SyncKind::Schedule,
    SyncKind::Button,
];

/// This LEDPlayr, as its own API sees it
pub fn local_server(cfg: &Config) -> Result<Server> {
    let web = cfg.web.as_ref();
    let ip = match web.and_then(|w| w.bind) {
        Some(ip) if !ip.is_unspecified() => ip,
        _ => Ipv4Addr::LOCALHOST,
    };
    let port = web.and_then(|w| w.port).unwrap_or(3000);
    Server::new(&format!("http://{ip}:{port}"))
}

/// The version of LEDPlayr a server runs
pub fn version_of(server: &Server) -> Result<String> {
    let system: Value = server.get("/api/system")?.expect("ask its version")?;
    system["version"]
        .as_str()
        .map(String::from)
        .ok_or_else(|| anyhow!("{} didn't say its version", server.address()))
}

/// Copies one thing, replacing it on `to` if it's there
pub fn copy(from: &Server, to: &Server, item: &SyncRef) -> Result<()> {
    match item.kind {
        SyncKind::Layout => copy_layout(from, to),
        SyncKind::Mesh => copy_mesh(from, to, &item.name),
        SyncKind::Scene => copy_scene(from, to, &item.name),
        SyncKind::Audio => copy_audio(from, to, &item.name),
        SyncKind::Picture => copy_picture(from, to, &item.name),
        SyncKind::Project => copy_project(from, to, &item.name),
        SyncKind::Sequence => copy_sequence(from, to, &item.name),
        SyncKind::Playlist => copy_playlist(from, to, &item.name),
        SyncKind::Schedule => copy_schedule(from, to, &item.name),
        SyncKind::Button => copy_button(from, to, &item.name),
    }
}

fn copy_layout(from: &Server, to: &Server) -> Result<()> {
    let mut layout: Value = from.get("/api/layout")?.expect("read the layout")?;
    // Saving needs the revision it replaces, so that it doesn't undo someone's changes
    // without knowing
    let theirs: Value = to.get("/api/layout")?.expect("read the layout")?;
    layout["revision"] = theirs["revision"].clone();
    to.put_json("/api/layout", &layout)?
        .expect::<Value>("save the layout")?;
    Ok(())
}

fn copy_mesh(from: &Server, to: &Server, name: &str) -> Result<()> {
    let meshes: Vec<Value> = from.get("/api/meshes")?.expect("list the meshes")?;
    let row = meshes
        .into_iter()
        .find(|m| m["name"] == name)
        .with_context(|| format!("There's no mesh called {name}"))?;

    let temp = download(from, &format!("/api/mesh/{}", escape(name)))?;
    to.upload(temp.path(), name)?.expect::<Value>("upload it")?;
    to.put_json(&format!("/api/mesh/{}", escape(name)), &row)?
        .expect::<Value>("save where it goes")?;
    Ok(())
}

fn copy_scene(from: &Server, to: &Server, name: &str) -> Result<()> {
    let path = format!("/api/scenes/{}", escape(name));
    let scene: Value = from.get(&path)?.expect("read it")?;
    to.put_json(&path, &scene)?.expect::<Value>("save it")?;
    Ok(())
}

/// Downloads a file to a temporary one, which is deleted when it's dropped. It's never
/// all in memory, as a sequence can be hundreds of MB.
fn download(from: &Server, path: &str) -> Result<NamedTempFile> {
    let mut temp = NamedTempFile::new().context("Couldn't save the download")?;
    let mut file = BufWriter::new(temp.as_file_mut());
    from.download(path, &mut file)?;
    file.flush().context("Couldn't save the download")?;
    drop(file);
    Ok(temp)
}

fn copy_audio(from: &Server, to: &Server, name: &str) -> Result<()> {
    let temp = download(from, &format!("/api/media/{}", escape(name)))?;
    to.upload(temp.path(), name)?.expect::<Value>("upload it")?;
    Ok(())
}

/// A picture is copied whole: its description, its frames and its original
fn copy_picture(from: &Server, to: &Server, name: &str) -> Result<()> {
    let path = format!("/api/picture/{}", escape(name));
    let files: Vec<String> = from
        .get(&format!("{path}/files"))?
        .expect("list its files")?;
    // Kept until they're sent
    let mut downloads = Vec::new();
    for file in files {
        let temp = download(from, &format!("{path}/{}", escape(&file)))
            .with_context(|| format!("Couldn't download its {file}"))?;
        downloads.push((file, temp));
    }
    let parts = downloads
        .iter()
        .map(|(file, temp)| Part::file(file, file, temp.path()))
        .collect();
    to.multipart("PUT", &path, parts)?
        .expect::<Value>("save it")?;
    Ok(())
}

fn copy_project(from: &Server, to: &Server, name: &str) -> Result<()> {
    let path = format!("/api/project/{}", escape(name));
    let project: Value = from.get(&path)?.expect("read it")?;
    to.put_json(&path, &project)?.expect::<Value>("save it")?;
    Ok(())
}

/// A sequence goes with its channel map, so it plays the same even if the layouts
/// differ, and with its audio and the project it was baked from
fn copy_sequence(from: &Server, to: &Server, name: &str) -> Result<()> {
    let path = format!("/api/sequence/{}", escape(name));
    let sync: Value = from
        .get(&format!("{path}/sync"))?
        .expect("read what it needs")?;
    let temp = download(from, &path)?;
    to.multipart(
        "POST",
        "/api/upload",
        vec![
            Part::text("sequence", sync.to_string()),
            Part::file("myfile", name, temp.path()),
        ],
    )?
    .expect::<Value>("upload it")?;
    Ok(())
}

/// A playlist names its sequences, so they need to be there first
fn copy_playlist(from: &Server, to: &Server, name: &str) -> Result<()> {
    let path = format!("/api/playlist/{}", escape(name));
    let playlist: Value = from.get(&path)?.expect("read it")?;
    to.put_json(&path, &playlist)?.expect::<Value>("save it")?;
    Ok(())
}

/// The ID of each playlist, by name
fn playlist_ids(server: &Server) -> Result<Vec<(String, i64)>> {
    let numbered: Vec<Value> = server
        .get("/api/playlists/numbered")?
        .expect("list playlists")?;
    Ok(numbered
        .into_iter()
        .filter_map(|p| Some((p["name"].as_str()?.to_string(), p["id"].as_i64()?)))
        .collect())
}

/// A schedule refers to its playlist by ID, which is different on each side, so it's
/// matched by name
fn copy_schedule(from: &Server, to: &Server, name: &str) -> Result<()> {
    let path = format!("/api/schedule/{}", escape(name));
    let mut schedule: Value = from.get(&path)?.expect("read it")?;
    let playlist = playlist_ids(from)?
        .into_iter()
        .find(|(_, id)| schedule["playlist_id"].as_i64() == Some(*id))
        .map(|(name, _)| name)
        .context("Its playlist is missing")?;
    let id = playlist_ids(to)?
        .into_iter()
        .find(|(n, _)| *n == playlist)
        .map(|(_, id)| id)
        .with_context(|| format!("Its playlist, {playlist}, isn't there. Copy it too."))?;
    schedule["playlist_id"] = id.into();
    to.put_json(&path, &schedule)?.expect::<Value>("save it")?;
    Ok(())
}

/// A button belongs to the LEDPlayr it connected to, so only what it does is copied,
/// to a button with the same ID
fn copy_button(from: &Server, to: &Server, name: &str) -> Result<()> {
    let path = format!("/api/button/{}", escape(name));
    let button: Value = from.get(&path)?.expect("read it")?;
    // Its settings and key, so the same hardware works with either
    let fields = [
        "name",
        "key",
        "receiver",
        "short_action",
        "short_target",
        "double_action",
        "double_target",
        "long_action",
        "long_target",
    ];
    let put: serde_json::Map<String, Value> = fields
        .into_iter()
        .map(|f| (f.to_string(), button[f].clone()))
        .collect();
    to.put_json(&path, &Value::Object(put))?
        .expect::<Value>("save it")?;
    Ok(())
}
