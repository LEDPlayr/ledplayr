use std::{
    collections::{HashMap, HashSet},
    time::Duration,
};

use chrono::{DateTime, Local};
use diesel::SqliteConnection;
use tokio::sync::mpsc::Sender;
use tokio::time::Instant;

use crate::{
    config::Config,
    models::{PlayerState, PlayerStatus},
};

pub struct State {
    pub cfg: Config,
    pub db_conn: SqliteConnection,
    pub player_ctrl: Sender<PlayerState>,
    pub player_status: PlayerStatus,
    /// What the player is playing, if anything
    pub playing: Option<Playing>,
    /// Controllers the player couldn't send to the last time it tried, by their ID
    pub unreachable: HashMap<String, Unreachable>,
    /// What's known about buttons that isn't kept in the database
    pub buttons: Buttons,
}

/// What's known about buttons that isn't kept in the database
#[derive(Debug, Default)]
pub struct Buttons {
    /// The receivers whose port is open, by name
    pub open: HashSet<String>,
    /// Each button's last press, by its id: its `seq`, and when it arrived
    pub presses: HashMap<i32, (u16, Instant)>,
}

/// Why a controller couldn't be sent to, and since when
#[derive(Debug, Clone)]
pub struct Unreachable {
    pub since: DateTime<Local>,
    pub error: String,
}

/// A sequence the player is playing, and where it's from
#[derive(Debug, Clone)]
pub struct Playing {
    pub playlist: Option<String>,
    pub sequence: String,
    /// What plays after it, if anything
    pub next_sequence: Option<String>,
    pub started: Instant,
    pub frame_count: u32,
    pub step_time: Duration,
    /// Which time round the playlist this is, from 1
    pub loop_number: u32,
    /// How many times the playlist plays, or `None` if it goes on until stopped
    pub loop_count: Option<u32>,
    /// When the schedule it's playing for ends
    pub until: Option<DateTime<Local>>,
}
