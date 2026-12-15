use std::collections::HashMap;

use chrono::{Datelike, Timelike};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::{IntoParams, ToSchema};

use crate::{db, patterns::TestSpec};

/// The device LEDPlayr is running on
#[derive(Debug, Serialize, ToSchema)]
pub struct System {
    #[schema(example = "raspberrypi")]
    pub hostname: String,
    /// LEDPlayr's version
    #[schema(example = "v0.5.0")]
    pub version: String,
    /// When this LEDPlayr was built, in RFC 3339, if it's known
    #[schema(example = "2026-12-14T10:31:26+00:00")]
    pub built: Option<String>,
    #[schema(example = "Debian GNU/Linux 12 (bookworm)")]
    pub os: Option<String>,
    #[schema(example = "6.4.4")]
    pub kernel: String,
    /// Load average over the last minute
    #[schema(example = 0.25)]
    pub load: Option<f32>,
    /// Proportion of memory in use, from 0 to 1
    #[schema(example = 0.5)]
    pub memory: Option<f32>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct SequenceMeta {
    #[schema(example = "sequence.fseq")]
    pub name: String,
    #[schema(example = 50)]
    pub step_time_ms: u32,
    #[schema(example = 100)]
    pub frame_count: u32,
    #[schema(example = 10)]
    pub channel_count: u32,
    /// Any additional variables
    #[schema(example = json!({"sp": "xLights"}))]
    pub variables: HashMap<String, String>,
    /// Associated audio track filename
    #[schema(example = "music.mp3")]
    pub audio_track: Option<String>,
    /// The project this was baked from
    #[schema(example = "my-project")]
    pub source_project: Option<String>,
    /// Whether the layout has changed in a way that could affect how this
    /// looks since it was baked. Always false for sequences that weren't.
    pub out_of_date: bool,
}

/// What a sequence needs besides its file to be the same on another LEDPlayr. An
/// upload can include it, as a field called `sequence` before the file.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SequenceSync {
    pub audio_track: Option<String>,
    pub source_project: Option<String>,
    pub layout_fingerprint: Option<String>,
    #[serde(default)]
    pub project_fingerprint: Option<String>,
    /// Which channels are which model's. Without one, an upload uses the imported
    /// layout's.
    pub channel_map: Option<ledplayr_layout::ChannelMap>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateSequence {
    /// Associated audio track filename, or null for none
    #[schema(example = "music.mp3")]
    pub audio_track: Option<String>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct FrameRange {
    /// The first frame, counting from 0
    pub start: u32,
    /// How many frames. Fewer are returned past the end of the sequence.
    #[param(maximum = 2000)]
    pub count: u32,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct BakeOptions {
    /// Step time in milliseconds
    #[param(example = 25)]
    pub step_time_ms: u8,
    /// Revision of the layout the frames were rendered with
    pub layout_revision: u64,
    /// Associated audio track filename
    pub audio_track: Option<String>,
    /// The project this was baked from
    pub source_project: Option<String>,
    /// The project's fingerprint, as it was baked, so the list of projects can tell
    /// whether it's changed since
    pub project_fingerprint: Option<String>,
}

#[derive(Debug, Default, Serialize, ToSchema)]
pub struct Status {
    /// Status
    #[schema(example = "error")]
    pub status: String,
    /// What went wrong
    #[schema(example = "Could not open file")]
    pub error: Option<String>,
}

#[derive(ToSchema)]
pub struct FileUpload {
    /// File to upload. Can be repeated.
    #[schema(value_type = String, format = Binary)]
    pub file: Vec<u8>,
}

#[derive(ToSchema)]
#[schema(value_type = String, format = Binary)]
pub struct BinaryFile(pub Vec<u8>);

/// An editable sequence-editor project document. The shape is owned and
/// validated by the frontend; the backend only stores/retrieves it as opaque JSON.
#[derive(ToSchema)]
#[schema(value_type = Object)]
pub struct ProjectDocument(pub Value);

/// A lightweight summary of a saved sequence-editor project, for the
/// listing page - avoids the frontend needing to fetch every project's
/// full (and only frontend-shaped) document just to show a few at-a-glance
/// fields. Extracted from the opaque JSON document via plain field access
/// (see `web/src/lib/sequenceProject.ts`'s `SequenceProject`/`Layer` shape,
/// which the backend otherwise never parses); any project document that
/// doesn't have a given field simply reports the listed default rather than
/// failing the whole listing.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct ProjectSummary {
    #[schema(example = "Reindeer Display")]
    pub name: String,
    /// Number of clips on the project's audio lane - a legacy project still
    /// holding the old single `audio_track` string (and no `audio_clips`
    /// array) reports 1, matching what the frontend's `normalizeProject`
    /// would synthesize on load.
    #[schema(example = 2)]
    pub audio_clip_count: usize,
    #[schema(example = 5)]
    pub layer_count: usize,
    #[schema(example = 4120)]
    pub duration_frames: u32,
    /// Milliseconds a frame, 25 if the project doesn't say
    #[schema(example = 25)]
    pub step_time_ms: u32,
    /// Why its sequence isn't what it'd be if it were baked now, if it isn't
    pub needs_baking: Option<NeedsBaking>,
}

/// Why a project's sequence isn't what it'd be if it were baked now
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum NeedsBaking {
    /// There's no sequence baked from it
    NeverBaked,
    /// It's been changed since it was baked
    Changed,
    /// The layout's changed since it was baked
    LayoutChanged,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct Playlist {
    #[schema(example = "Christmas")]
    pub name: String,
    #[schema(example = "")]
    pub description: String,
    /// Keep playing until stopped, ignoring `loop_count`
    #[schema(example = false)]
    pub repeat: bool,
    #[schema(example = 1)]
    pub loop_count: i32,
    pub entries: Vec<PlaylistEntry>,
    /// The project it's baked from, which decides its entries. Ignored when saving: its
    /// entries stay as they were.
    #[serde(default)]
    #[schema(example = json!(null))]
    pub source_project: Option<String>,
}

/// The sequences baked from a project, for its playlist
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct ProjectPlaylist {
    /// The whole project's sequence, which is never removed
    #[schema(example = "Start.fseq")]
    pub sequence: String,
    /// Its chapters' sequences, in order, if it has any. Without them, a playlist already
    /// baked from it plays `sequence`, and no playlist is made.
    pub chapters: Vec<Chapter>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct Chapter {
    #[schema(example = "Start - Loop.fseq")]
    pub sequence: String,
    /// Move on after playing `times` times, rather than repeating
    #[schema(example = false)]
    pub play_once: bool,
    #[serde(default = "once")]
    #[schema(example = 1)]
    pub times: i32,
}

fn once() -> i32 {
    1
}

/// What baking a project did to its playlist
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct BakedPlaylist {
    /// The playlist's name, if it has one
    #[schema(example = "Start")]
    pub playlist: Option<String>,
    /// The sequences of chapters that have gone, which were deleted
    pub removed: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct PlaylistEntry {
    #[schema(example = "sequence.fseq")]
    pub sequence: String,
    #[schema(example = true)]
    pub enabled: bool,
    /// Move on after playing `times` times, rather than repeating this sequence until
    /// the playlist's stopped
    #[schema(example = true)]
    pub play_once: bool,
    /// How many times it plays in a row, when it moves on. 1 if it isn't given.
    #[serde(default = "once")]
    #[schema(example = 1)]
    pub times: i32,
    /// Length in seconds. Ignored when saving.
    #[schema(example = 30)]
    pub duration: Option<f32>,
}

#[derive(Debug, PartialEq, Serialize, Clone, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PlayerState {
    Schedule,
    Playlist(String),
    Sequence(String),
    Test(TestSpec),
    Stop,
}

/// What the player is doing, and what it's playing
#[derive(Debug, Serialize, ToSchema)]
pub struct NowPlaying {
    pub status: PlayerStatus,
    /// The playlist it's playing from, if it's playing one
    #[schema(example = "Evening")]
    pub playlist: Option<String>,
    #[schema(example = "Jingle Bells")]
    pub sequence: Option<String>,
    /// How far into the sequence it was when this was sent
    #[schema(example = 61250)]
    pub elapsed_ms: Option<u64>,
    /// How long the sequence is
    #[schema(example = 184000)]
    pub duration_ms: Option<u64>,
    /// Which time round the playlist it is, from 1
    #[schema(example = 2)]
    pub loop_number: Option<u32>,
    /// How many times the playlist plays, or null if it goes on until it's stopped
    #[schema(example = 3)]
    pub loop_count: Option<u32>,
    /// When the schedule it's playing for ends, as a time of day on the player's clock
    #[schema(example = "22:00")]
    pub until: Option<String>,
    /// What plays after this sequence, if anything
    #[schema(example = "Silent Night")]
    pub next_sequence: Option<String>,
    /// The date on the player's clock, so the page can say when shows are from it
    #[schema(example = "2026-12-12")]
    pub today: String,
    /// The shows still to start on the next day that has any, earliest first. They start
    /// whether or not the scheduler is running now.
    pub upcoming: Vec<UpcomingShow>,
}

/// A time a schedule will start a show
#[derive(Debug, Serialize, ToSchema)]
pub struct UpcomingShow {
    #[schema(example = "Evening")]
    pub schedule: String,
    #[schema(example = "Christmas")]
    pub playlist: String,
    /// On the player's clock
    #[schema(example = "2026-12-12T17:00")]
    pub start: String,
    #[schema(example = "2026-12-12T22:00")]
    pub end: String,
}

#[derive(Debug, PartialEq, Serialize, Clone, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PlayerStatus {
    Scheduler,
    Playlist,
    Sequence,
    Testing,
    Stopped,
}

#[derive(Debug, PartialEq, Serialize, Clone, ToSchema)]
pub struct NumberedPlaylist {
    #[schema(example = "name")]
    pub name: String,
    #[schema(example = 1)]
    pub id: i32,
}

#[derive(Debug, PartialEq, Serialize, Deserialize, Clone, ToSchema)]
pub struct Schedule {
    #[schema(example = "Schedule")]
    pub name: String,
    #[schema(example = 1)]
    pub playlist_id: i32,
    #[schema(example = true)]
    pub enabled: bool,

    #[schema(example = "1920-01-01", format = "date")]
    pub start_date: String,
    #[schema(example = "1970-01-01", format = "date")]
    pub end_date: String,
    #[schema(example = "00:00", format = "time")]
    pub start_time: String,
    #[schema(example = "00:00", format = "time")]
    pub end_time: String,

    #[schema(example = true)]
    pub monday: bool,
    #[schema(example = true)]
    pub tuesday: bool,
    #[schema(example = true)]
    pub wednesday: bool,
    #[schema(example = true)]
    pub thursday: bool,
    #[schema(example = true)]
    pub friday: bool,
    #[schema(example = true)]
    pub saturday: bool,
    #[schema(example = true)]
    pub sunday: bool,
}

/// What to set the clock to
#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct SetTime {
    /// The time on the clock in `timezone`, without a zone
    #[schema(example = "2026-12-14T17:00:00")]
    pub time: String,
    /// The time zone to use from now on, which `time` is in
    #[schema(example = "Europe/London")]
    pub timezone: String,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct TimeAndTimezone {
    /// Current server time in RFC3339 format
    pub time: String,
    /// Current server timezone name (e.g., "Europe/London")
    pub timezone: String,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct BluetoothDevice {
    /// Device MAC address
    pub mac_address: String,
    /// Device name (if available)
    pub name: Option<String>,
    /// Whether device is currently connected
    pub connected: bool,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct BluetoothConnect {
    /// MAC address of device to connect
    pub mac_address: String,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct AudioDevice {
    /// Device name
    pub name: String,
    /// Whether shows play on this device
    pub is_default: bool,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct SetDefaultAudio {
    /// Name of the device shows play on
    pub device_name: String,
}

/// The system volume of the device shows play on, as `alsamixer` shows it
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, utoipa::ToSchema)]
pub struct Volume {
    /// From 0 to 1
    #[schema(example = 0.8)]
    pub level: f64,
    /// Whether it's muted, or null if it can't be
    #[schema(example = false)]
    pub muted: Option<bool>,
    /// The mixer control it's set with
    #[schema(example = "Master")]
    pub control: String,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct SetVolume {
    /// From 0 to 1, or left as it is if it's not given
    #[schema(example = 0.8)]
    pub level: Option<f64>,
    /// Whether to mute it, or left as it is if it's not given
    pub muted: Option<bool>,
}

impl TryFrom<db::models::Schedule> for Schedule {
    type Error = String;

    fn try_from(value: db::models::Schedule) -> Result<Self, Self::Error> {
        let start_date = match chrono::NaiveDate::from_num_days_from_ce_opt(value.start_date) {
            Some(s) => s,
            None => {
                tracing::error!("Could not convert start_date");
                return Err("Could not convert start_date".into());
            }
        }
        .format("%Y-%m-%d")
        .to_string();

        let end_date = match chrono::NaiveDate::from_num_days_from_ce_opt(value.end_date) {
            Some(s) => s,
            None => {
                tracing::error!("Could not convert end_date");
                return Err("Could not convert end_date".into());
            }
        }
        .format("%Y-%m-%d")
        .to_string();

        let start_time =
            match chrono::NaiveTime::from_num_seconds_from_midnight_opt(value.start_time as u32, 0)
            {
                Some(s) => s,
                None => {
                    tracing::error!("Could not convert start_time");
                    return Err("Could not convert start_time".into());
                }
            }
            .format("%H:%M")
            .to_string();

        let end_time =
            match chrono::NaiveTime::from_num_seconds_from_midnight_opt(value.end_time as u32, 0) {
                Some(s) => s,
                None => {
                    tracing::error!("Could not convert end_time");
                    return Err("Could not convert end_time".into());
                }
            }
            .format("%H:%M")
            .to_string();

        Ok(Schedule {
            name: value.name,
            playlist_id: value.playlist_id,
            enabled: value.enabled,
            start_date,
            end_date,
            start_time,
            end_time,
            monday: value.monday,
            tuesday: value.tuesday,
            wednesday: value.wednesday,
            thursday: value.thursday,
            friday: value.friday,
            saturday: value.saturday,
            sunday: value.sunday,
        })
    }
}

impl TryFrom<Schedule> for db::models::NewSchedule {
    type Error = String;

    fn try_from(value: Schedule) -> Result<Self, Self::Error> {
        let start_date = match chrono::NaiveDate::parse_from_str(&value.start_date, "%Y-%m-%d") {
            Ok(d) => d,
            Err(_) => return Err("Start date isn't a valid date".into()),
        }
        .num_days_from_ce();

        let end_date = match chrono::NaiveDate::parse_from_str(&value.end_date, "%Y-%m-%d") {
            Ok(d) => d,
            Err(_) => return Err("End date isn't a valid date".into()),
        }
        .num_days_from_ce();

        let start_time = match chrono::NaiveTime::parse_from_str(&value.start_time, "%H:%M") {
            Ok(d) => d,
            Err(_) => return Err("Start time isn't a valid time".into()),
        }
        .num_seconds_from_midnight();

        let end_time = match chrono::NaiveTime::parse_from_str(&value.end_time, "%H:%M") {
            Ok(d) => d,
            Err(_) => return Err("End time isn't a valid time".into()),
        }
        .num_seconds_from_midnight();

        Ok(db::models::NewSchedule {
            name: value.name,
            playlist_id: value.playlist_id,
            enabled: value.enabled,
            start_date,
            end_date,
            start_time: start_time as i64,
            end_time: end_time as i64,
            monday: value.monday,
            tuesday: value.tuesday,
            wednesday: value.wednesday,
            thursday: value.thursday,
            friday: value.friday,
            saturday: value.saturday,
            sunday: value.sunday,
        })
    }
}

/// A picture, GIF or video, as frames the size the lights need. The browser makes the
/// frames when it's uploaded, and they're kept with the original.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct Picture {
    /// Taken from the folder it's kept in
    #[serde(default)]
    #[schema(required = true)]
    pub name: String,
    /// Of each frame, in pixels
    pub width: u32,
    pub height: u32,
    /// How long each frame shows, in milliseconds
    pub durations_ms: Vec<u32>,
    /// Frames are kept side by side in images of this many frames, `columns` across
    pub frames_per_sheet: u32,
    pub columns: u32,
    /// The name of the file it was made from
    pub original_name: String,
    /// The size of the original, in pixels
    pub original_width: u32,
    pub original_height: u32,
    /// What each frame is called, when the picture was made from several images: the
    /// name of the image it came from. A face's are how its mouth shapes are found.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frame_names: Option<Vec<String>>,
}

impl Picture {
    /// The images the frames are kept in
    pub fn sheets(&self) -> usize {
        self.durations_ms
            .len()
            .div_ceil(self.frames_per_sheet.max(1) as usize)
    }
}

#[derive(ToSchema)]
pub struct PictureUpload {
    /// `picture.json`, describing the frames
    #[schema(value_type = String, format = Binary)]
    pub picture: Vec<u8>,
    /// `frames-0.png`, `frames-1.png` and so on
    #[schema(value_type = Vec<String>, format = Binary)]
    pub frames: Vec<Vec<u8>>,
    /// The file it was made from, as `original.` and its extension. A picture made from
    /// several images keeps them in a zip.
    #[schema(value_type = String, format = Binary)]
    pub original: Vec<u8>,
}

/// An audio file, and what plays it
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct MediaDetails {
    #[schema(example = "jingle.mp3")]
    pub name: String,
    /// How big the file is, in bytes
    #[schema(example = 3_200_000)]
    pub bytes: u64,
    /// How long it plays, if that can be told without decoding all of it
    #[schema(example = 180.5)]
    pub seconds: Option<f32>,
    /// The sequences it plays with
    pub sequences: Vec<String>,
    /// The projects with it on their audio lane
    pub projects: Vec<String>,
    /// The project a bake mixed it down from, if it's a mixdown
    #[schema(example = json!(null))]
    pub baked_from: Option<String>,
}

/// A new name for a file
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct Rename {
    #[schema(example = "jingle bells.mp3")]
    pub name: String,
}
