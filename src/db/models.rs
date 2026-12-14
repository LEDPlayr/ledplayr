use diesel::{
    associations::{Associations, Identifiable},
    deserialize::Queryable,
    prelude::Insertable,
    query_builder::AsChangeset,
    Selectable,
};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::{db::schema, fseq::parser::FSeq};

/// What pressing a button does
#[derive(
    diesel_derive_enum::DbEnum, Debug, Clone, Copy, PartialEq, Serialize, Deserialize, ToSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    NoAction,
    Schedule,
    Playlist,
    Sequence,
    Stop,
}

/// How a button was pressed. The button decides, as only it knows the timing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PressKind {
    #[default]
    Short,
    Double,
    Long,
}

/// A button, which tells LEDPlayr when it's pressed. See docs/internals/ButtonProtocol.md.
#[derive(Queryable, Selectable, Identifiable, PartialEq, Debug, Serialize, ToSchema)]
#[diesel(table_name = schema::buttons)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
pub struct Button {
    /// From 1 to 65535, given out when it's added
    pub id: i32,
    pub name: String,
    /// Sent with every message, to show it's this button
    pub key: String,
    /// The receiver it's heard through, or none for HTTP
    pub receiver: Option<String>,
    pub short_action: Action,
    /// The playlist or sequence a short press plays, if it plays one
    pub short_target: String,
    pub double_action: Action,
    pub double_target: String,
    pub long_action: Action,
    pub long_target: String,
    /// The percentage left, from its last status report, if it's on a battery
    pub battery: Option<f32>,
    /// What's wrong, from its last status report, or empty
    pub error: String,
    /// When it was last heard from, in Unix seconds
    pub last_heard: Option<i64>,
    /// When it was last pressed, in Unix seconds
    pub last_pressed: Option<i64>,
}

impl Button {
    /// What a kind of press does, and the playlist or sequence it plays
    pub fn action(&self, kind: PressKind) -> (Action, &str) {
        match kind {
            PressKind::Short => (self.short_action, &self.short_target),
            PressKind::Double => (self.double_action, &self.double_target),
            PressKind::Long => (self.long_action, &self.long_target),
        }
    }
}

/// A button's settings: what it's called, where it's heard, and what it does
#[derive(Insertable, AsChangeset, PartialEq, Debug, Serialize, Deserialize, ToSchema)]
#[diesel(table_name = schema::buttons)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
#[diesel(treat_none_as_null = true)]
pub struct ButtonSettings {
    pub name: String,
    /// The receiver it's heard through, or none for HTTP
    pub receiver: Option<String>,
    pub short_action: Action,
    pub short_target: String,
    pub double_action: Action,
    pub double_target: String,
    pub long_action: Action,
    pub long_target: String,
}

#[derive(Queryable, Selectable, Identifiable, PartialEq, Debug, Serialize, ToSchema)]
#[diesel(table_name = schema::meshes)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
pub struct Mesh {
    pub id: i32,
    pub name: String,
    pub scale_x: f32,
    pub scale_y: f32,
    pub scale_z: f32,
    pub pos_x: f32,
    pub pos_y: f32,
    pub pos_z: f32,
    pub rot_x: f32,
    pub rot_y: f32,
    pub rot_z: f32,
    /// The power the house's colours are raised to: 1 shows them as they are, and more
    /// than 1 darkens the middle tones
    pub gamma: f32,
}

#[derive(Insertable, PartialEq, Debug, AsChangeset, Deserialize, ToSchema)]
#[diesel(table_name = schema::meshes)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
pub struct NewMesh {
    pub name: String,
    pub scale_x: f32,
    pub scale_y: f32,
    pub scale_z: f32,
    pub pos_x: f32,
    pub pos_y: f32,
    pub pos_z: f32,
    pub rot_x: f32,
    pub rot_y: f32,
    pub rot_z: f32,
    /// Left out by older LEDPlayrs, which show the house's colours as they are
    #[serde(default = "plain_gamma")]
    pub gamma: f32,
}

fn plain_gamma() -> f32 {
    1.0
}

#[derive(Queryable, Selectable, Identifiable, PartialEq, Debug)]
#[diesel(table_name = schema::playlists)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
pub struct Playlist {
    pub id: i32,
    pub name: String,
    pub description: String,
    pub repeat: bool,
    pub loop_count: i32,
    /// The project it was baked from, which keeps its sequences up to date
    pub source_project: Option<String>,
}

#[derive(Insertable, PartialEq, Debug, AsChangeset)]
#[diesel(table_name = schema::playlists)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
pub struct NewPlaylist {
    pub name: String,
    pub description: String,
    pub repeat: bool,
    pub loop_count: i32,
}

#[derive(Insertable, PartialEq, Debug)]
#[diesel(table_name = schema::playlists)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
pub struct UpdatePlaylist {
    pub name: Option<String>,
    pub description: Option<String>,
    pub repeat: Option<bool>,
    pub loop_count: Option<i32>,
}

#[derive(Queryable, Selectable, Identifiable, PartialEq, Serialize, Debug, ToSchema)]
#[diesel(table_name = schema::scenes)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
pub struct Scene {
    pub id: i32,
    pub name: String,
    pub cam_pos_x: f32,
    pub cam_pos_y: f32,
    pub cam_pos_z: f32,
    pub cam_rot_x: f32,
    pub cam_rot_y: f32,
    pub cam_rot_z: f32,
    pub cam_zoom: f32,
    pub ctrl_x: f32,
    pub ctrl_y: f32,
    pub ctrl_z: f32,
}

#[derive(Insertable, PartialEq, Debug, AsChangeset, Deserialize, ToSchema)]
#[diesel(table_name = schema::scenes)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
pub struct NewScene {
    pub name: String,
    pub cam_pos_x: f32,
    pub cam_pos_y: f32,
    pub cam_pos_z: f32,
    pub cam_rot_x: f32,
    pub cam_rot_y: f32,
    pub cam_rot_z: f32,
    pub cam_zoom: f32,
    pub ctrl_x: f32,
    pub ctrl_y: f32,
    pub ctrl_z: f32,
}

#[derive(Queryable, Selectable, Identifiable, PartialEq, Debug)]
#[diesel(table_name = schema::sequences)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
pub struct Sequence {
    pub id: i32,
    pub name: String,
    pub timestamp: String,
    pub step_time: i32,
    pub frames: i32,
    pub channels: i32,
    pub audio_track: Option<String>,
    pub source_project: Option<String>,
    /// Describes the sequence's frames. Sequences without one use the layout's
    /// imported map.
    pub channel_map_id: Option<String>,
    /// Identifies the layout the sequence was baked from
    pub layout_fingerprint: Option<String>,
    /// Identifies the project as it was when it was baked, as the editor works it out
    pub project_fingerprint: Option<String>,
}

#[derive(Queryable, Selectable, Identifiable, Associations, PartialEq, Debug)]
#[diesel(belongs_to(Playlist))]
#[diesel(table_name = schema::schedules)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
pub struct Schedule {
    pub id: i32,
    pub name: String,
    pub playlist_id: i32,
    pub enabled: bool,

    pub start_date: i32,
    pub end_date: i32,
    pub start_time: i64,
    pub end_time: i64,

    pub monday: bool,
    pub tuesday: bool,
    pub wednesday: bool,
    pub thursday: bool,
    pub friday: bool,
    pub saturday: bool,
    pub sunday: bool,
}

#[derive(Queryable, Selectable, Identifiable, Associations, PartialEq, Debug)]
#[diesel(belongs_to(Sequence))]
#[diesel(table_name = schema::variables)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
pub struct Variable {
    pub id: i32,
    pub sequence_id: i32,
    pub name: String,
    pub value: String,
}

#[derive(Insertable, Identifiable, Selectable, Queryable, Associations, Debug, AsChangeset)]
#[diesel(belongs_to(Playlist))]
#[diesel(belongs_to(Sequence))]
#[diesel(table_name = schema::playlists_sequences)]
#[diesel(primary_key(playlist_id, sequence_id))]
pub struct PlaylistSequence {
    pub playlist_id: i32,
    pub sequence_id: i32,
    pub sort_by: i32,
    pub enabled: bool,
    pub play_once: bool,
    pub times: i32,
}

#[derive(Insertable, PartialEq, Debug, AsChangeset)]
#[diesel(table_name = schema::sequences)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
#[diesel(treat_none_as_null = true)]
pub struct NewSequence {
    pub name: String,
    pub timestamp: String,
    pub step_time: i32,
    pub frames: i32,
    pub channels: i32,
    pub audio_track: Option<String>,
    pub source_project: Option<String>,
    pub channel_map_id: Option<String>,
    pub layout_fingerprint: Option<String>,
    pub project_fingerprint: Option<String>,
}

impl NewSequence {
    /// What can be worked out from the sequence itself
    pub fn new(name: &str, fseq: &FSeq) -> Self {
        Self {
            name: name.into(),
            timestamp: fseq.uuid.to_string(),
            step_time: fseq.step_time_ms.into(),
            frames: fseq.frame_count as i32,
            channels: fseq.channel_count as i32,
            audio_track: None,
            source_project: None,
            channel_map_id: None,
            layout_fingerprint: None,
            project_fingerprint: None,
        }
    }
}

#[derive(Insertable, PartialEq, Debug, AsChangeset)]
#[diesel(table_name = schema::schedules)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
pub struct NewSchedule {
    pub name: String,
    pub playlist_id: i32,
    pub enabled: bool,

    pub start_date: i32,
    pub end_date: i32,
    pub start_time: i64,
    pub end_time: i64,

    pub monday: bool,
    pub tuesday: bool,
    pub wednesday: bool,
    pub thursday: bool,
    pub friday: bool,
    pub saturday: bool,
    pub sunday: bool,
}

#[derive(Insertable, PartialEq, Debug)]
#[diesel(table_name = schema::variables)]
#[diesel(check_for_backend(diesel::sqlite::Sqlite))]
pub struct NewVariable {
    pub sequence_id: i32,
    pub name: String,
    pub value: String,
}

pub struct SequencePlus {
    pub enabled: bool,
    pub play_once: bool,
    /// How many times it plays, if it moves on
    pub times: i32,
    pub sequence: Sequence,
}

pub struct NewSequencePlus {
    pub enabled: bool,
    pub play_once: bool,
    pub times: i32,
    pub sequence: String,
}

/// How many times a playlist's sequence plays before the next one: `None` to repeat until
/// it's stopped
pub type Plays = Option<u32>;

pub fn plays(play_once: bool, times: i32) -> Plays {
    play_once.then_some(times.max(1) as u32)
}

pub type PlaylistAndSeq = (Playlist, Vec<SequencePlus>);
pub type NewPlaylistAndSeq = (NewPlaylist, Vec<NewSequencePlus>);
pub type NextSchedule = (Schedule, Playlist, Vec<(Plays, Sequence)>);
