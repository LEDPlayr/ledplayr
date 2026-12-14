use std::sync::Arc;

use axum::extract;
use parking_lot::Mutex;

use crate::state::State;

/// The server's state, as the router holds it
pub type Shared = Arc<Mutex<State>>;
/// The server's state, as a handler takes it
pub type AppState = extract::State<Shared>;

pub mod router;

mod buttons;
mod config;
mod error;
mod files;
mod layout;
mod logs;
mod media;
mod meshes;
mod pictures;
mod player;
mod playlists;
mod projects;
mod same_site;
mod scenes;
mod schedules;
mod sequences;
mod stored_file;
mod sync;
mod system;
mod testing;
mod upload;
