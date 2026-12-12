//! Copies things from one LEDPlayr to another, through each one's public API. This
//! LEDPlayr is reached the same way, over loopback, so a copy in either direction goes
//! through the same checks as an upload or a save in the UI.

use std::{io::Write, net::Ipv4Addr};

use anyhow::{anyhow, bail, Context, Result};
use ledplayr_client::{escape, Server};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;

use super::SyncKind;
use crate::config::Config;

/// One thing to copy
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct SyncRef {
    pub kind: SyncKind,
    pub name: String,
}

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
pub const COPYABLE: [SyncKind; 3] = [SyncKind::Layout, SyncKind::Mesh, SyncKind::Scene];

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
        _ => bail!("{:?}s can't be copied yet", item.kind),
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
    let meshes: Vec<Value> = from.get("/api/meshes")?.expect("list the house models")?;
    let row = meshes
        .into_iter()
        .find(|m| m["name"] == name)
        .with_context(|| format!("There's no house model called {name}"))?;

    let file = from.get(&format!("/api/mesh/{}", escape(name)))?;
    if !file.ok() {
        bail!("Couldn't download {name}: {}", file.error());
    }
    let mut temp = tempfile::NamedTempFile::new().context("Couldn't save the download")?;
    temp.write_all(&file.body)?;
    temp.flush()?;

    to.upload(temp.path(), name)?
        .expect::<Value>(&format!("upload {name}"))?;
    to.put_json(&format!("/api/mesh/{}", escape(name)), &row)?
        .expect::<Value>(&format!("save where {name} goes"))?;
    Ok(())
}

fn copy_scene(from: &Server, to: &Server, name: &str) -> Result<()> {
    let path = format!("/api/scenes/{}", escape(name));
    let scene: Value = from.get(&path)?.expect(&format!("read the scene {name}"))?;
    to.put_json(&path, &scene)?
        .expect::<Value>(&format!("save the scene {name}"))?;
    Ok(())
}
