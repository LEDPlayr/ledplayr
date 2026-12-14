use anyhow::{anyhow, bail, Context, Result};
use chrono::{Datelike, Timelike};
use diesel::{
    result::Error::NotFound, sqlite::Sqlite, BelongingToDsl, Connection, ExpressionMethods,
    Insertable, OptionalExtension, QueryDsl, RunQueryDsl, SelectableHelper, SqliteConnection,
};
use diesel_migrations::{embed_migrations, EmbeddedMigrations, MigrationHarness};

use ledplayr_layout::ChannelMap;

use crate::{config::Config, fseq};
use models::*;
use schema::*;

pub mod models;
pub mod schema;

pub const MIGRATIONS: EmbeddedMigrations = embed_migrations!("migrations");

pub fn get(cfg: &Config) -> Result<SqliteConnection> {
    match SqliteConnection::establish(&cfg.database_url) {
        Ok(connection) => Ok(connection),
        Err(e) => bail!("Error connecting to database: {e}"),
    }
}

pub fn run_migrations(connection: &mut impl MigrationHarness<Sqlite>) -> Result<()> {
    tracing::info!("Running database migrations");

    if let Err(e) = connection.run_pending_migrations(MIGRATIONS) {
        bail!(e.to_string());
    }

    Ok(())
}

pub fn get_sequences(conn: &mut SqliteConnection) -> Result<Vec<Sequence>> {
    sequences::table
        .load::<Sequence>(conn)
        .map_err(|e| anyhow!(e))
}

pub fn get_sequence(
    conn: &mut SqliteConnection,
    n: String,
) -> Result<Option<(Sequence, Vec<Variable>)>> {
    match sequences::table
        .filter(sequences::name.eq(n))
        .select(Sequence::as_select())
        .first(conn)
    {
        Ok(seq) => {
            let vars = Variable::belonging_to(&seq)
                .select(Variable::as_select())
                .load(conn)
                .map_err(|e| anyhow!(e))?;

            Ok(Some((seq, vars)))
        }
        Err(NotFound) => Ok(None),
        Err(e) => Err(anyhow!(e)),
    }
}

/// Create or replace a sequence
pub fn save_sequence(
    conn: &mut SqliteConnection,
    sequence: NewSequence,
    variables: &[fseq::parser::Variable],
) -> Result<()> {
    conn.transaction(|conn| {
        diesel::insert_into(sequences::table)
            .values(&sequence)
            .on_conflict(sequences::name)
            .do_update()
            .set(&sequence)
            .execute(conn)?;

        let sequence_id = sequences::table
            .filter(sequences::name.eq(&sequence.name))
            .select(sequences::id)
            .first::<i32>(conn)?;

        diesel::delete(variables::table.filter(variables::sequence_id.eq(sequence_id)))
            .execute(conn)?;
        for v in variables {
            NewVariable {
                sequence_id,
                name: v.code.clone(),
                value: v.data.clone(),
            }
            .insert_into(variables::table)
            .execute(conn)?;
        }

        Ok(())
    })
}

pub fn del_sequence(conn: &mut SqliteConnection, n: String) -> Result<Option<()>> {
    conn.transaction(|conn| {
        let seq_id = match sequences::table
            .filter(sequences::name.eq(n))
            .select(sequences::id)
            .first::<i32>(conn)
            .optional()?
        {
            Some(id) => id,
            None => return Ok(None),
        };
        // The variables point at the sequence, so they go first
        diesel::delete(variables::table.filter(variables::sequence_id.eq(seq_id))).execute(conn)?;
        diesel::delete(sequences::table.filter(sequences::id.eq(seq_id))).execute(conn)?;
        Ok(Some(()))
    })
}

/// The names of the playlists that play the sequence called `name`
pub fn playlists_with_sequence(conn: &mut SqliteConnection, name: &str) -> Result<Vec<String>> {
    Ok(playlists_sequences::table
        .inner_join(playlists::table)
        .inner_join(sequences::table)
        .filter(sequences::name.eq(name))
        .select(playlists::name)
        .distinct()
        .order(playlists::name)
        .load(conn)?)
}

pub fn set_audio_track(
    conn: &mut SqliteConnection,
    name: &str,
    audio_track: Option<String>,
) -> Result<Option<()>> {
    let updated = diesel::update(sequences::table)
        .set(sequences::audio_track.eq(audio_track))
        .filter(sequences::name.eq(name))
        .execute(conn)?;

    Ok((updated > 0).then_some(()))
}

/// Store a channel map, if it isn't already, and return its ID
pub fn save_channel_map(conn: &mut SqliteConnection, map: &ChannelMap) -> Result<String> {
    let id = map.id();
    diesel::insert_into(channel_maps::table)
        .values((
            channel_maps::id.eq(&id),
            channel_maps::map.eq(serde_json::to_string(map)?),
        ))
        .on_conflict_do_nothing()
        .execute(conn)?;

    Ok(id)
}

pub fn get_channel_map(conn: &mut SqliteConnection, id: &str) -> Result<Option<ChannelMap>> {
    let map = channel_maps::table
        .filter(channel_maps::id.eq(id))
        .select(channel_maps::map)
        .first::<String>(conn)
        .optional()?;

    map.map(|m| serde_json::from_str(&m).context("Invalid channel map"))
        .transpose()
}

pub fn get_playlists(conn: &mut SqliteConnection) -> Result<Vec<Playlist>> {
    playlists::table
        .load::<Playlist>(conn)
        .map_err(|e| anyhow!(e))
}

pub fn get_playlist(
    conn: &mut SqliteConnection,
    playlist: String,
) -> Result<Option<PlaylistAndSeq>> {
    let playlist = match playlists::table
        .filter(playlists::name.eq(playlist))
        .select(Playlist::as_select())
        .first(conn)
    {
        Ok(p) => p,
        Err(NotFound) => return Ok(None),
        Err(e) => return Err(anyhow!(e)),
    };

    let sequences = match playlists_sequences::table
        .filter(playlists_sequences::playlist_id.eq(playlist.id))
        .order_by(playlists_sequences::sort_by.asc())
        .inner_join(sequences::table)
        .select((
            playlists_sequences::enabled,
            playlists_sequences::play_once,
            playlists_sequences::times,
            Sequence::as_select(),
        ))
        .load::<(bool, bool, i32, Sequence)>(conn)
    {
        Ok(v) => v,
        Err(NotFound) => return Ok(None),
        Err(e) => return Err(anyhow!(e)),
    };

    let sequences = sequences
        .into_iter()
        .map(|(enabled, play_once, times, seq)| SequencePlus {
            enabled,
            play_once,
            times,
            sequence: seq,
        })
        .collect();

    Ok(Some((playlist, sequences)))
}

pub fn new_playlist(
    conn: &mut SqliteConnection,
    to_insert: NewPlaylistAndSeq,
) -> Result<Option<()>> {
    let (playlist, seqs) = to_insert;

    if let Err(e) = diesel::insert_into(playlists::table)
        .values(&playlist)
        .on_conflict(playlists::name)
        .do_update()
        .set(&playlist)
        .execute(conn)
    {
        return Err(anyhow!(e));
    }

    let playlist_id = match playlists::table
        .filter(playlists::name.eq(playlist.name))
        .select(playlists::id)
        .first(conn)
    {
        Ok(p) => p,
        Err(NotFound) => return Ok(None),
        Err(e) => return Err(anyhow!(e)),
    };

    set_entries(conn, playlist_id, seqs)
}

/// Makes the playlist play `seqs`, in order. `None` if one of them isn't a sequence.
fn set_entries(
    conn: &mut SqliteConnection,
    playlist_id: i32,
    seqs: Vec<NewSequencePlus>,
) -> Result<Option<()>> {
    // Clear all current playlist items
    diesel::delete(playlists_sequences::table)
        .filter(playlists_sequences::playlist_id.eq(playlist_id))
        .execute(conn)?;

    for (i, s) in seqs.into_iter().enumerate() {
        let sequence_id = match sequences::table
            .filter(sequences::name.eq(&s.sequence))
            .select(sequences::id)
            .first(conn)
        {
            Ok(s) => s,
            Err(NotFound) => return Ok(None),
            Err(e) => return Err(anyhow!(e)),
        };

        let link = PlaylistSequence {
            playlist_id,
            sequence_id,
            sort_by: i as i32,
            enabled: s.enabled,
            play_once: s.play_once,
            times: s.times.max(1),
        };

        if let Err(e) = diesel::insert_into(playlists_sequences::table)
            .values(&link)
            .execute(conn)
        {
            return Err(anyhow!(e));
        }
    }

    Ok(Some(()))
}

/// The playlist baked from the project called `project`, if there is one
pub fn linked_playlist(conn: &mut SqliteConnection, project: &str) -> Result<Option<Playlist>> {
    Ok(playlists::table
        .filter(playlists::source_project.eq(project))
        .select(Playlist::as_select())
        .first(conn)
        .optional()?)
}

/// A project's playlist, once it's been baked
#[derive(Debug, PartialEq)]
pub struct LinkedPlaylist {
    /// Its name, if it has one
    pub name: Option<String>,
    /// The sequences it played before that it doesn't now
    pub dropped: Vec<String>,
}

/**
 * Makes the playlist baked from `project` play `entries`, in order. If there isn't one,
 * it's made when `create` is set: named after the project, or with a number after the
 * name if a playlist already has it. Its name, description and how it repeats are its
 * own, and left as they are.
 */
pub fn set_project_playlist(
    conn: &mut SqliteConnection,
    project: &str,
    entries: Vec<NewSequencePlus>,
    create: bool,
) -> Result<LinkedPlaylist> {
    conn.transaction(|conn| {
        let playlist = match linked_playlist(conn, project)? {
            Some(playlist) => playlist,
            None if !create => {
                return Ok(LinkedPlaylist {
                    name: None,
                    dropped: Vec::new(),
                })
            }
            None => {
                let taken: Vec<String> = playlists::table.select(playlists::name).load(conn)?;
                let mut name = project.to_string();
                for n in 2.. {
                    if !taken.contains(&name) {
                        break;
                    }
                    name = format!("{project} {n}");
                }
                let new = NewPlaylist {
                    name,
                    description: String::new(),
                    repeat: false,
                    loop_count: 1,
                };
                diesel::insert_into(playlists::table)
                    .values((&new, playlists::source_project.eq(project)))
                    .execute(conn)?;
                linked_playlist(conn, project)?.context("The new playlist wasn't saved")?
            }
        };

        let before: Vec<String> = playlists_sequences::table
            .filter(playlists_sequences::playlist_id.eq(playlist.id))
            .inner_join(sequences::table)
            .select(sequences::name)
            .load(conn)?;
        let mut dropped: Vec<String> = before
            .into_iter()
            .filter(|name| !entries.iter().any(|e| &e.sequence == name))
            .collect();
        dropped.dedup();

        if set_entries(conn, playlist.id, entries)?.is_none() {
            bail!("A sequence for the playlist wasn't found");
        }
        Ok(LinkedPlaylist {
            name: Some(playlist.name),
            dropped,
        })
    })
}

/// Stops the playlist following its project, so it's an ordinary one. `None` if there's
/// no playlist called `name`.
pub fn detach_playlist(conn: &mut SqliteConnection, name: &str) -> Result<Option<()>> {
    let detached = diesel::update(playlists::table.filter(playlists::name.eq(name)))
        .set(playlists::source_project.eq(None::<String>))
        .execute(conn)?;
    Ok((detached > 0).then_some(()))
}

/// Stops any playlist following the project, as it's gone
pub fn detach_project_playlists(conn: &mut SqliteConnection, project: &str) -> Result<()> {
    diesel::update(playlists::table.filter(playlists::source_project.eq(project)))
        .set(playlists::source_project.eq(None::<String>))
        .execute(conn)?;
    Ok(())
}

/// Renames a playlist where it is, so the schedules that play it still do. `None` if
/// there's no playlist called `from`; an error if one's already called `to`.
pub fn rename_playlist(conn: &mut SqliteConnection, from: &str, to: &str) -> Result<Option<()>> {
    let taken = playlists::table
        .filter(playlists::name.eq(to))
        .select(playlists::id)
        .first::<i32>(conn)
        .optional()?;
    if taken.is_some() {
        bail!("There's already a playlist called '{to}'");
    }
    let renamed = diesel::update(playlists::table.filter(playlists::name.eq(from)))
        .set(playlists::name.eq(to))
        .execute(conn)?;
    Ok((renamed > 0).then_some(()))
}

pub fn del_playlist(conn: &mut SqliteConnection, playlist_name: String) -> Result<Option<()>> {
    conn.transaction(|conn| {
        let playlist_id = match playlists::table
            .filter(playlists::name.eq(&playlist_name))
            .select(playlists::id)
            .first::<i32>(conn)
            .optional()?
        {
            Some(id) => id,
            None => return Ok(None),
        };
        diesel::delete(playlists_sequences::table)
            .filter(playlists_sequences::playlist_id.eq(playlist_id))
            .execute(conn)?;
        diesel::delete(playlists::table.filter(playlists::id.eq(playlist_id))).execute(conn)?;
        Ok(Some(()))
    })
}

/// Makes the sequences that play the audio file `from` play `to`, which it's renamed to
pub fn rename_audio_track(conn: &mut SqliteConnection, from: &str, to: &str) -> Result<()> {
    diesel::update(sequences::table.filter(sequences::audio_track.eq(from)))
        .set(sequences::audio_track.eq(to))
        .execute(conn)?;
    Ok(())
}

/// The names of the schedules that play the playlist called `name`
pub fn schedules_with_playlist(conn: &mut SqliteConnection, name: &str) -> Result<Vec<String>> {
    Ok(schedules::table
        .inner_join(playlists::table)
        .filter(playlists::name.eq(name))
        .select(schedules::name)
        .order(schedules::name)
        .load(conn)?)
}

/// Names for a message: `'A'`, `'A' and 'B'` or `'A', 'B' and 'C'`
pub fn name_list(names: &[String]) -> String {
    let quoted: Vec<_> = names.iter().map(|n| format!("'{n}'")).collect();
    match quoted.split_last() {
        None => String::new(),
        Some((last, [])) => last.clone(),
        Some((last, rest)) => format!("{} and {last}", rest.join(", ")),
    }
}

pub fn get_current_schedule(conn: &mut SqliteConnection) -> Result<Option<NextSchedule>> {
    let now = chrono::offset::Local::now().naive_local();

    let mut q = schedules::table.into_boxed();

    // Add today into filter
    q = match now.weekday() {
        chrono::Weekday::Mon => q.filter(schedules::monday.eq(true)),
        chrono::Weekday::Tue => q.filter(schedules::tuesday.eq(true)),
        chrono::Weekday::Wed => q.filter(schedules::wednesday.eq(true)),
        chrono::Weekday::Thu => q.filter(schedules::thursday.eq(true)),
        chrono::Weekday::Fri => q.filter(schedules::friday.eq(true)),
        chrono::Weekday::Sat => q.filter(schedules::saturday.eq(true)),
        chrono::Weekday::Sun => q.filter(schedules::sunday.eq(true)),
    };

    let schedule = match q
        .filter(schedules::enabled.eq(true))
        .filter(schedules::start_date.le(now.date().num_days_from_ce()))
        .filter(schedules::end_date.ge(now.date().num_days_from_ce()))
        .filter(schedules::start_time.le(now.time().num_seconds_from_midnight() as i64))
        .filter(schedules::end_time.ge(now.time().num_seconds_from_midnight() as i64))
        .order(schedules::start_date.asc())
        .order(schedules::start_time.asc())
        .select(Schedule::as_select())
        .first(conn)
    {
        Ok(s) => s,
        Err(NotFound) => return Ok(None),
        Err(e) => return Err(anyhow!(e)),
    };

    let playlist = match playlists::table
        .filter(playlists::id.eq(schedule.playlist_id))
        .select(Playlist::as_select())
        .first(conn)
    {
        Ok(p) => p,
        Err(NotFound) => return Ok(None),
        Err(e) => return Err(anyhow!(e)),
    };

    let sequences = playlists_sequences::table
        .filter(playlists_sequences::playlist_id.eq(playlist.id))
        .filter(playlists_sequences::enabled.eq(true))
        .inner_join(sequences::table)
        .select((
            playlists_sequences::play_once,
            playlists_sequences::times,
            Sequence::as_select(),
        ))
        .order_by(playlists_sequences::sort_by.asc())
        .load::<(bool, i32, Sequence)>(conn)?
        .into_iter()
        .map(|(play_once, times, sequence)| (plays(play_once, times), sequence))
        .collect();

    Ok(Some((schedule, playlist, sequences)))
}

pub fn get_schedules(conn: &mut SqliteConnection) -> Result<Vec<Schedule>> {
    schedules::table
        .load::<Schedule>(conn)
        .map_err(|e| anyhow!(e))
}

pub fn get_schedule(conn: &mut SqliteConnection, schedule: String) -> Result<Option<Schedule>> {
    match schedules::table
        .filter(schedules::name.eq(schedule))
        .select(Schedule::as_select())
        .first(conn)
    {
        Ok(s) => Ok(Some(s)),
        Err(NotFound) => Ok(None),
        Err(e) => Err(anyhow!(e)),
    }
}

pub fn new_schedule(conn: &mut SqliteConnection, schedule: NewSchedule) -> Result<()> {
    match diesel::insert_into(schedules::table)
        .values(&schedule)
        .on_conflict(schedules::name)
        .do_update()
        .set(&schedule)
        .execute(conn)
    {
        Ok(_) => Ok(()),
        Err(e) => Err(anyhow!(e)),
    }
}

/// Another of the same kind already has the name something's being given
#[derive(Debug, thiserror::Error)]
#[error("There's already a {kind} called '{name}'")]
pub struct NameTaken {
    pub kind: &'static str,
    pub name: String,
}

/// Replace the schedule called `name` with `schedule`, which can rename it. One that
/// isn't there is created, unless it's being renamed, when it's `None`. Fails with
/// `NameTaken` if another schedule has the new name.
pub fn put_schedule(
    conn: &mut SqliteConnection,
    name: &str,
    schedule: NewSchedule,
) -> Result<Option<()>> {
    conn.transaction(|conn| {
        if schedule.name != name {
            let taken = schedules::table
                .filter(schedules::name.eq(&schedule.name))
                .count()
                .get_result::<i64>(conn)?;
            if taken > 0 {
                return Err(NameTaken {
                    kind: "schedule",
                    name: schedule.name,
                }
                .into());
            }
        }
        let updated = diesel::update(schedules::table.filter(schedules::name.eq(name)))
            .set(&schedule)
            .execute(conn)?;
        if updated > 0 {
            return Ok(Some(()));
        }
        if schedule.name != name {
            return Ok(None);
        }
        diesel::insert_into(schedules::table)
            .values(&schedule)
            .execute(conn)?;
        Ok(Some(()))
    })
}

pub fn del_schedule(conn: &mut SqliteConnection, schedule: String) -> Result<Option<()>> {
    let deleted =
        diesel::delete(schedules::table.filter(schedules::name.eq(schedule))).execute(conn)?;
    Ok((deleted > 0).then_some(()))
}

pub fn get_scenes(conn: &mut SqliteConnection) -> Result<Vec<Scene>> {
    scenes::table.load::<Scene>(conn).map_err(|e| anyhow!(e))
}

pub fn get_scene(conn: &mut SqliteConnection, scene: String) -> Result<Option<Scene>> {
    match scenes::table
        .filter(scenes::name.eq(scene))
        .select(Scene::as_select())
        .first(conn)
    {
        Ok(s) => Ok(Some(s)),
        Err(NotFound) => Ok(None),
        Err(e) => Err(anyhow!(e)),
    }
}

pub fn new_scene(conn: &mut SqliteConnection, scene: NewScene) -> Result<()> {
    match diesel::insert_into(scenes::table)
        .values(&scene)
        .on_conflict(scenes::name)
        .do_update()
        .set(&scene)
        .execute(conn)
    {
        Ok(_) => Ok(()),
        Err(e) => Err(anyhow!(e)),
    }
}

pub fn del_scene(conn: &mut SqliteConnection, scene: String) -> Result<Option<()>> {
    let deleted = diesel::delete(scenes::table.filter(scenes::name.eq(scene))).execute(conn)?;
    Ok((deleted > 0).then_some(()))
}

pub fn get_meshes(conn: &mut SqliteConnection) -> Result<Vec<Mesh>> {
    meshes::table.load::<Mesh>(conn).map_err(|e| anyhow!(e))
}

pub fn get_mesh(conn: &mut SqliteConnection, mesh: String) -> Result<Option<Mesh>> {
    match meshes::table
        .filter(meshes::name.eq(mesh))
        .select(Mesh::as_select())
        .first(conn)
    {
        Ok(m) => Ok(Some(m)),
        Err(NotFound) => Ok(None),
        Err(e) => Err(anyhow!(e)),
    }
}

pub fn new_mesh(conn: &mut SqliteConnection, mesh: NewMesh) -> Result<()> {
    match diesel::insert_into(meshes::table)
        .values(&mesh)
        .on_conflict(meshes::name)
        .do_update()
        .set(&mesh)
        .execute(conn)
    {
        Ok(_) => Ok(()),
        Err(e) => Err(anyhow!(e)),
    }
}

pub fn del_mesh(conn: &mut SqliteConnection, mesh: String) -> Result<Option<()>> {
    let deleted = diesel::delete(meshes::table.filter(meshes::name.eq(mesh))).execute(conn)?;
    Ok((deleted > 0).then_some(()))
}

/// The audio output chosen on the Settings page, which is kept as a setting
pub const AUDIO_DEVICE: &str = "audio_device";

/// A setting chosen in the web interface, if it's been chosen
pub fn get_setting(conn: &mut SqliteConnection, name: &str) -> Result<Option<String>> {
    settings::table
        .find(name)
        .select(settings::value)
        .first(conn)
        .optional()
        .map_err(|e| anyhow!(e))
}

/// Keep a setting, or forget it with `None`
pub fn set_setting(conn: &mut SqliteConnection, name: &str, value: Option<&str>) -> Result<()> {
    match value {
        Some(value) => diesel::replace_into(settings::table)
            .values((settings::name.eq(name), settings::value.eq(value)))
            .execute(conn)?,
        None => diesel::delete(settings::table.find(name)).execute(conn)?,
    };
    Ok(())
}

pub fn get_buttons(conn: &mut SqliteConnection) -> Result<Vec<Button>> {
    buttons::table
        .order(buttons::id)
        .load::<Button>(conn)
        .map_err(|e| anyhow!(e))
}

pub fn get_button(conn: &mut SqliteConnection, id: i32) -> Result<Option<Button>> {
    buttons::table
        .find(id)
        .select(Button::as_select())
        .first(conn)
        .optional()
        .map_err(|e| anyhow!(e))
}

/// The highest id a button can have, as it's sent as 16 bits
pub const MAX_BUTTON_ID: i32 = 65535;

/// Adds a button with the next free id and the given key
pub fn add_button(
    conn: &mut SqliteConnection,
    settings: &ButtonSettings,
    key: &str,
) -> Result<Button> {
    conn.transaction(|conn| {
        let taken: Vec<i32> = buttons::table
            .select(buttons::id)
            .order(buttons::id)
            .load(conn)?;
        // The first gap, or after the last
        let id = taken
            .iter()
            .zip(1..)
            .find(|(t, n)| *t != n)
            .map_or(taken.len() as i32 + 1, |(_, n)| n);
        if id > MAX_BUTTON_ID {
            bail!("There are already {MAX_BUTTON_ID} buttons");
        }
        diesel::insert_into(buttons::table)
            .values((buttons::id.eq(id), buttons::key.eq(key), settings))
            .execute(conn)?;
        get_button(conn, id)?.context("The button wasn't added")
    })
}

/// Changes a button's settings, or adds it with this id if there isn't one. A new button
/// without a key gets `new_key`; an existing one keeps its key unless it's given one.
pub fn put_button(
    conn: &mut SqliteConnection,
    id: i32,
    settings: &ButtonSettings,
    key: Option<&str>,
    new_key: impl FnOnce() -> String,
) -> Result<Button> {
    if !(1..=MAX_BUTTON_ID).contains(&id) {
        bail!("A button's id is from 1 to {MAX_BUTTON_ID}");
    }
    conn.transaction(|conn| {
        if get_button(conn, id)?.is_some() {
            diesel::update(buttons::table.find(id))
                .set(settings)
                .execute(conn)?;
            if let Some(key) = key {
                diesel::update(buttons::table.find(id))
                    .set(buttons::key.eq(key))
                    .execute(conn)?;
            }
        } else {
            let key = key.map_or_else(new_key, str::to_string);
            diesel::insert_into(buttons::table)
                .values((buttons::id.eq(id), buttons::key.eq(key), settings))
                .execute(conn)?;
        }
        get_button(conn, id)?.context("The button wasn't saved")
    })
}

/// Gives a button a new key, so the old one stops working
pub fn set_button_key(conn: &mut SqliteConnection, id: i32, key: &str) -> Result<Option<Button>> {
    diesel::update(buttons::table.find(id))
        .set(buttons::key.eq(key))
        .execute(conn)?;
    get_button(conn, id)
}

/// Keeps a button's status report, and that it's been heard from
pub fn set_button_status(
    conn: &mut SqliteConnection,
    id: i32,
    battery: Option<f32>,
    error: &str,
    now: i64,
) -> Result<()> {
    diesel::update(buttons::table.find(id))
        .set((
            buttons::battery.eq(battery),
            buttons::error.eq(error),
            buttons::last_heard.eq(now),
        ))
        .execute(conn)?;
    Ok(())
}

/// Notes that a button has been heard from, and pressed if it was
pub fn button_heard(conn: &mut SqliteConnection, id: i32, pressed: bool, now: i64) -> Result<()> {
    let button = buttons::table.find(id);
    if pressed {
        diesel::update(button)
            .set((buttons::last_heard.eq(now), buttons::last_pressed.eq(now)))
            .execute(conn)?;
    } else {
        diesel::update(button)
            .set(buttons::last_heard.eq(now))
            .execute(conn)?;
    }
    Ok(())
}

pub fn del_button(conn: &mut SqliteConnection, id: i32) -> Result<Option<()>> {
    let deleted = diesel::delete(buttons::table.find(id)).execute(conn)?;
    Ok((deleted > 0).then_some(()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conn() -> SqliteConnection {
        let mut conn = SqliteConnection::establish(":memory:").unwrap();
        run_migrations(&mut conn).unwrap();
        conn
    }

    #[test]
    fn settings_are_kept_changed_and_forgotten() {
        let conn = &mut conn();
        assert_eq!(get_setting(conn, AUDIO_DEVICE).unwrap(), None);
        set_setting(conn, AUDIO_DEVICE, Some("USB Audio")).unwrap();
        set_setting(conn, AUDIO_DEVICE, Some("pipewire")).unwrap();
        assert_eq!(
            get_setting(conn, AUDIO_DEVICE).unwrap().as_deref(),
            Some("pipewire")
        );
        set_setting(conn, AUDIO_DEVICE, None).unwrap();
        assert_eq!(get_setting(conn, AUDIO_DEVICE).unwrap(), None);
    }

    fn playlist(conn: &mut SqliteConnection, name: &str) -> i32 {
        let new = NewPlaylist {
            name: name.into(),
            description: String::new(),
            repeat: true,
            loop_count: 1,
        };
        new_playlist(conn, (new, Vec::new())).unwrap().unwrap();
        get_playlist(conn, name.into()).unwrap().unwrap().0.id
    }

    fn every_day(name: &str, playlist_id: i32) -> NewSchedule {
        NewSchedule {
            name: name.into(),
            playlist_id,
            enabled: true,
            start_date: 0,
            end_date: 0,
            start_time: 0,
            end_time: 0,
            monday: true,
            tuesday: true,
            wednesday: true,
            thursday: true,
            friday: true,
            saturday: true,
            sunday: true,
        }
    }

    fn schedule(conn: &mut SqliteConnection, name: &str, playlist_id: i32) {
        new_schedule(conn, every_day(name, playlist_id)).unwrap();
    }

    #[test]
    fn a_schedule_is_renamed_in_place() {
        let mut conn = conn();
        let conn = &mut conn;
        let id = playlist(conn, "Show");
        schedule(conn, "Evenings", id);
        schedule(conn, "Weekends", id);
        let before = get_schedule(conn, "Evenings".into()).unwrap().unwrap();

        // Onto another's name, nothing changes
        let e = put_schedule(conn, "Evenings", every_day("Weekends", id)).unwrap_err();
        assert!(e.is::<NameTaken>());
        assert_eq!(get_schedules(conn).unwrap().len(), 2);

        let mut renamed = every_day("Nights", id);
        renamed.enabled = false;
        assert_eq!(put_schedule(conn, "Evenings", renamed).unwrap(), Some(()));
        assert!(get_schedule(conn, "Evenings".into()).unwrap().is_none());
        let after = get_schedule(conn, "Nights".into()).unwrap().unwrap();
        assert_eq!(after.id, before.id);
        assert!(!after.enabled);
        assert_eq!(get_schedules(conn).unwrap().len(), 2);

        // Renaming one that isn't there doesn't make it
        let missing = every_day("Mornings", id);
        assert_eq!(put_schedule(conn, "Gone", missing).unwrap(), None);
        // But saving one under its own name does, as sync does
        let new = every_day("Mornings", id);
        assert_eq!(put_schedule(conn, "Mornings", new).unwrap(), Some(()));
        assert_eq!(get_schedules(conn).unwrap().len(), 3);
    }

    #[test]
    fn deleting_says_whether_it_was_there() {
        let mut conn = conn();
        let conn = &mut conn;
        let id = playlist(conn, "Show");
        schedule(conn, "Evenings", id);
        new_scene(
            conn,
            NewScene {
                name: "Front".into(),
                cam_pos_x: 0.0,
                cam_pos_y: 0.0,
                cam_pos_z: 0.0,
                cam_rot_x: 0.0,
                cam_rot_y: 0.0,
                cam_rot_z: 0.0,
                cam_zoom: 1.0,
                ctrl_x: 0.0,
                ctrl_y: 0.0,
                ctrl_z: 0.0,
            },
        )
        .unwrap();
        new_mesh(
            conn,
            NewMesh {
                name: "house.glb".into(),
                scale_x: 1.0,
                scale_y: 1.0,
                scale_z: 1.0,
                pos_x: 0.0,
                pos_y: 0.0,
                pos_z: 0.0,
                rot_x: 0.0,
                rot_y: 0.0,
                rot_z: 0.0,
                gamma: 1.0,
            },
        )
        .unwrap();

        assert_eq!(del_schedule(conn, "Evenings".into()).unwrap(), Some(()));
        assert_eq!(del_schedule(conn, "Evenings".into()).unwrap(), None);
        assert_eq!(del_scene(conn, "Front".into()).unwrap(), Some(()));
        assert_eq!(del_scene(conn, "Front".into()).unwrap(), None);
        assert_eq!(del_mesh(conn, "house.glb".into()).unwrap(), Some(()));
        assert_eq!(del_mesh(conn, "house.glb".into()).unwrap(), None);
    }

    fn sequence(conn: &mut SqliteConnection, name: &str) {
        let new = NewSequence {
            name: name.into(),
            timestamp: String::new(),
            step_time: 25,
            frames: 1,
            channels: 3,
            audio_track: None,
            source_project: None,
            channel_map_id: None,
            layout_fingerprint: None,
            project_fingerprint: None,
        };
        let vars = [fseq::parser::Variable {
            code: "sp".into(),
            data: "xLights".into(),
        }];
        save_sequence(conn, new, &vars).unwrap();
    }

    fn playlist_of(conn: &mut SqliteConnection, name: &str, seqs: &[&str]) -> i32 {
        let new = NewPlaylist {
            name: name.into(),
            description: String::new(),
            repeat: true,
            loop_count: 1,
        };
        let entries = seqs
            .iter()
            .map(|s| NewSequencePlus {
                enabled: true,
                play_once: false,
                times: 1,
                sequence: s.to_string(),
            })
            .collect();
        new_playlist(conn, (new, entries)).unwrap().unwrap();
        get_playlist(conn, name.into()).unwrap().unwrap().0.id
    }

    #[test]
    fn finds_what_uses_a_sequence_or_playlist() {
        let mut conn = conn();
        sequence(&mut conn, "Snow.fseq");
        sequence(&mut conn, "Stars.fseq");
        sequence(&mut conn, "Spare.fseq");
        let carols = playlist_of(&mut conn, "Carols", &["Snow.fseq", "Snow.fseq"]);
        playlist_of(&mut conn, "Evening", &["Stars.fseq", "Snow.fseq"]);
        schedule(&mut conn, "Weekends", carols);
        schedule(&mut conn, "Christmas Eve", carols);

        assert_eq!(
            playlists_with_sequence(&mut conn, "Snow.fseq").unwrap(),
            ["Carols", "Evening"]
        );
        assert!(playlists_with_sequence(&mut conn, "Spare.fseq")
            .unwrap()
            .is_empty());
        assert_eq!(
            schedules_with_playlist(&mut conn, "Carols").unwrap(),
            ["Christmas Eve", "Weekends"]
        );
        assert!(schedules_with_playlist(&mut conn, "Evening")
            .unwrap()
            .is_empty());
    }

    #[test]
    fn deletes_unused_sequences_and_playlists() {
        let mut conn = conn();
        sequence(&mut conn, "Snow.fseq");
        sequence(&mut conn, "Spare.fseq");
        playlist_of(&mut conn, "Evening", &["Snow.fseq"]);

        // Along with its variables
        assert_eq!(
            del_sequence(&mut conn, "Spare.fseq".into()).unwrap(),
            Some(())
        );
        assert_eq!(del_sequence(&mut conn, "Spare.fseq".into()).unwrap(), None);

        // The database refuses one still in a playlist, and nothing changes
        assert!(del_sequence(&mut conn, "Snow.fseq".into()).is_err());
        assert!(get_sequence(&mut conn, "Snow.fseq".into())
            .unwrap()
            .is_some());

        assert_eq!(del_playlist(&mut conn, "Evening".into()).unwrap(), Some(()));
        assert_eq!(del_playlist(&mut conn, "Evening".into()).unwrap(), None);
        assert_eq!(
            del_sequence(&mut conn, "Snow.fseq".into()).unwrap(),
            Some(())
        );
    }

    #[test]
    fn a_playlist_in_a_schedule_keeps_its_sequences() {
        let mut conn = conn();
        sequence(&mut conn, "Snow.fseq");
        let id = playlist_of(&mut conn, "Evening", &["Snow.fseq"]);
        schedule(&mut conn, "Every night", id);

        assert!(del_playlist(&mut conn, "Evening".into()).is_err());
        let (_, entries) = get_playlist(&mut conn, "Evening".into()).unwrap().unwrap();
        assert_eq!(entries.len(), 1);
    }

    #[test]
    fn lists_names() {
        let names = |n: &[&str]| name_list(&n.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert_eq!(names(&["A"]), "'A'");
        assert_eq!(names(&["A", "B"]), "'A' and 'B'");
        assert_eq!(names(&["A", "B", "C"]), "'A', 'B' and 'C'");
    }

    #[test]
    fn renaming_a_playlist_keeps_its_schedules() {
        let mut conn = conn();
        let id = playlist(&mut conn, "Evening");
        playlist(&mut conn, "Carols");
        schedule(&mut conn, "Every night", id);

        rename_playlist(&mut conn, "Evening", "Late")
            .unwrap()
            .unwrap();
        let names: Vec<_> = get_playlists(&mut conn)
            .unwrap()
            .into_iter()
            .map(|p| p.name)
            .collect();
        assert_eq!(names, ["Late", "Carols"]);
        let schedule = get_schedule(&mut conn, "Every night".into())
            .unwrap()
            .unwrap();
        assert_eq!(schedule.playlist_id, id);

        // Not onto another's name, or from one that isn't there
        assert!(rename_playlist(&mut conn, "Late", "Carols").is_err());
        assert_eq!(rename_playlist(&mut conn, "Nowhere", "Else").unwrap(), None);
    }

    fn entries(names: &[(&str, bool)]) -> Vec<NewSequencePlus> {
        names
            .iter()
            .map(|(name, play_once)| NewSequencePlus {
                enabled: true,
                play_once: *play_once,
                times: 1,
                sequence: (*name).into(),
            })
            .collect()
    }

    fn played(conn: &mut SqliteConnection, playlist: &str) -> Vec<(String, bool)> {
        get_playlist(conn, playlist.into())
            .unwrap()
            .unwrap()
            .1
            .into_iter()
            .map(|s| (s.sequence.name, s.play_once))
            .collect()
    }

    #[test]
    fn a_project_playlist_is_made_once_and_then_updated() {
        let mut conn = conn();
        for name in ["Start.fseq", "Start - Intro.fseq", "Start - Loop.fseq"] {
            sequence(&mut conn, name);
        }

        // Without chapters, nothing is made
        let none =
            set_project_playlist(&mut conn, "Start", entries(&[("Start.fseq", true)]), false);
        assert_eq!(none.unwrap().name, None);
        assert!(get_playlists(&mut conn).unwrap().is_empty());

        let made = set_project_playlist(
            &mut conn,
            "Start",
            entries(&[("Start - Intro.fseq", true), ("Start - Loop.fseq", false)]),
            true,
        )
        .unwrap();
        assert_eq!(made.name.as_deref(), Some("Start"));
        let id = get_playlist(&mut conn, "Start".into())
            .unwrap()
            .unwrap()
            .0
            .id;

        // A schedule plays it, and it's been given another name and its own description
        schedule(&mut conn, "Evenings", id);
        rename_playlist(&mut conn, "Start", "Christmas").unwrap();
        diesel::update(playlists::table)
            .set(playlists::description.eq("Mine"))
            .execute(&mut conn)
            .unwrap();

        // Baked again with one chapter fewer, it's the same playlist
        let again = set_project_playlist(
            &mut conn,
            "Start",
            entries(&[("Start - Loop.fseq", false)]),
            false,
        )
        .unwrap();
        assert_eq!(again.name.as_deref(), Some("Christmas"));
        assert_eq!(again.dropped, vec!["Start - Intro.fseq".to_string()]);
        assert_eq!(
            played(&mut conn, "Christmas"),
            vec![("Start - Loop.fseq".into(), false)]
        );
        let (playlist, _) = get_playlist(&mut conn, "Christmas".into())
            .unwrap()
            .unwrap();
        assert_eq!((playlist.id, playlist.description.as_str()), (id, "Mine"));
        assert_eq!(
            schedules_with_playlist(&mut conn, "Christmas").unwrap(),
            ["Evenings"]
        );
    }

    #[test]
    fn a_playlist_someone_made_keeps_its_name() {
        let mut conn = conn();
        sequence(&mut conn, "Start - Loop.fseq");
        playlist_of(&mut conn, "Start", &["Start - Loop.fseq"]);
        playlist_of(&mut conn, "Start 2", &[]);

        let made = set_project_playlist(
            &mut conn,
            "Start",
            entries(&[("Start - Loop.fseq", false)]),
            true,
        )
        .unwrap();
        assert_eq!(made.name.as_deref(), Some("Start 3"));
        // The one that was there already is left alone
        assert_eq!(
            played(&mut conn, "Start"),
            vec![("Start - Loop.fseq".into(), false)]
        );
        assert_eq!(
            get_playlist(&mut conn, "Start".into())
                .unwrap()
                .unwrap()
                .0
                .source_project,
            None
        );
    }

    #[test]
    fn a_detached_playlist_is_left_alone_and_a_new_one_made() {
        let mut conn = conn();
        sequence(&mut conn, "Start - Loop.fseq");
        let loop_entry = || entries(&[("Start - Loop.fseq", false)]);
        set_project_playlist(&mut conn, "Start", loop_entry(), true).unwrap();

        assert_eq!(detach_playlist(&mut conn, "Start").unwrap(), Some(()));
        assert_eq!(detach_playlist(&mut conn, "Missing").unwrap(), None);
        assert_eq!(linked_playlist(&mut conn, "Start").unwrap(), None);

        let made = set_project_playlist(&mut conn, "Start", loop_entry(), true).unwrap();
        assert_eq!(made.name.as_deref(), Some("Start 2"));

        // Once the project's deleted, nothing follows it
        detach_project_playlists(&mut conn, "Start").unwrap();
        assert_eq!(linked_playlist(&mut conn, "Start").unwrap(), None);
    }

    #[test]
    fn a_sequence_can_play_several_times_in_a_row() {
        let mut conn = conn();
        sequence(&mut conn, "Chorus.fseq");
        let new = NewPlaylist {
            name: "Song".into(),
            description: String::new(),
            repeat: false,
            loop_count: 1,
        };
        let chorus = NewSequencePlus {
            enabled: true,
            play_once: true,
            times: 3,
            sequence: "Chorus.fseq".into(),
        };
        new_playlist(&mut conn, (new, vec![chorus]))
            .unwrap()
            .unwrap();
        let (_, entries) = get_playlist(&mut conn, "Song".into()).unwrap().unwrap();
        assert_eq!(entries[0].times, 3);
        // As the player sees it
        assert_eq!(
            models::plays(entries[0].play_once, entries[0].times),
            Some(3)
        );
        assert_eq!(models::plays(false, 3), None);
    }
}
