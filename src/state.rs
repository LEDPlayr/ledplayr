use std::{
    collections::{HashMap, HashSet},
    time::Duration,
};

use chrono::{DateTime, Local};
use diesel::SqliteConnection;
use parking_lot::Mutex;
use tokio::sync::mpsc::Sender;
use tokio::time::Instant;

use crate::{
    config::Config,
    models::{PlayerState, PlayerStatus},
};

/// What the server's tasks share. Each part has its own lock, held briefly and never
/// while reading or writing a file, so one part being busy doesn't hold up the others.
pub struct State {
    /// Never changes once the server's started
    pub cfg: Config,
    pub db: Mutex<SqliteConnection>,
    /// Asks the player to start or stop something
    pub player_ctrl: Sender<PlayerState>,
    pub player: Mutex<Player>,
    /// What's known about buttons that isn't kept in the database
    pub buttons: Mutex<Buttons>,
    /// Held while the layout's saved, so two saves can't both pass its revision check
    pub layout: Mutex<()>,
}

impl State {
    pub fn new(cfg: Config, db: SqliteConnection, player_ctrl: Sender<PlayerState>) -> Self {
        Self {
            cfg,
            db: Mutex::new(db),
            player_ctrl,
            player: Mutex::new(Player::default()),
            buttons: Mutex::new(Buttons::default()),
            layout: Mutex::new(()),
        }
    }
}

/// What the player's doing, for the home page
#[derive(Debug)]
pub struct Player {
    pub status: PlayerStatus,
    /// What it's playing, if anything
    pub playing: Option<Playing>,
    /// Controllers it couldn't send to the last time it tried, by their ID
    pub unreachable: HashMap<String, Unreachable>,
}

impl Default for Player {
    fn default() -> Self {
        Self {
            status: PlayerStatus::Stopped,
            playing: None,
            unreachable: HashMap::new(),
        }
    }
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
