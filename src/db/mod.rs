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
    match sequences::table
        .filter(sequences::name.eq(n))
        .select(sequences::id)
        .first::<i32>(conn)
    {
        Ok(seq_id) => {
            diesel::delete(sequences::table.filter(sequences::id.eq(seq_id))).execute(conn)?;
            diesel::delete(variables::table.filter(variables::sequence_id.eq(seq_id)))
                .execute(conn)?;
            Ok(Some(()))
        }
        Err(NotFound) => Ok(None),
        Err(e) => Err(anyhow!(e)),
    }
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
            Sequence::as_select(),
        ))
        .load::<(bool, bool, Sequence)>(conn)
    {
        Ok(v) => v,
        Err(NotFound) => return Ok(None),
        Err(e) => return Err(anyhow!(e)),
    };

    let sequences = sequences
        .into_iter()
        .map(|(enabled, play_once, seq)| SequencePlus {
            enabled,
            play_once,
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
    let playlist_id = match playlists::table
        .filter(playlists::name.eq(&playlist_name))
        .select(playlists::id)
        .first::<i32>(conn)
    {
        Ok(p) => p,
        Err(NotFound) => return Ok(None),
        Err(e) => return Err(anyhow!(e)),
    };

    diesel::delete(playlists_sequences::table)
        .filter(playlists_sequences::playlist_id.eq(playlist_id))
        .execute(conn)?;

    match diesel::delete(playlists::table)
        .filter(playlists::name.eq(&playlist_name))
        .execute(conn)
    {
        Ok(_) => Ok(Some(())),
        Err(NotFound) => Ok(None),
        Err(e) => Err(anyhow!(e)),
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
        .select((playlists_sequences::play_once, Sequence::as_select()))
        .order_by(playlists_sequences::sort_by.asc())
        .load::<(bool, Sequence)>(conn)?;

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

pub fn del_schedule(conn: &mut SqliteConnection, schedule: String) -> Result<Option<()>> {
    match diesel::delete(schedules::table)
        .filter(schedules::name.eq(schedule))
        .execute(conn)
    {
        Ok(_) => Ok(Some(())),
        Err(NotFound) => Ok(None),
        Err(e) => Err(anyhow!(e)),
    }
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
    match diesel::delete(scenes::table)
        .filter(scenes::name.eq(scene))
        .execute(conn)
    {
        Ok(_) => Ok(Some(())),
        Err(NotFound) => Ok(None),
        Err(e) => Err(anyhow!(e)),
    }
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
    match diesel::delete(meshes::table)
        .filter(meshes::name.eq(mesh))
        .execute(conn)
    {
        Ok(_) => Ok(Some(())),
        Err(NotFound) => Ok(None),
        Err(e) => Err(anyhow!(e)),
    }
}

pub fn get_buttons(conn: &mut SqliteConnection) -> Result<Vec<Button>> {
    buttons::table.load::<Button>(conn).map_err(|e| anyhow!(e))
}

pub fn get_button(conn: &mut SqliteConnection, id: i32) -> Result<Option<Button>> {
    match buttons::table
        .filter(buttons::id.eq(id))
        .select(Button::as_select())
        .first(conn)
    {
        Ok(m) => Ok(Some(m)),
        Err(NotFound) => Ok(None),
        Err(e) => Err(anyhow!(e)),
    }
}

pub fn new_button(conn: &mut SqliteConnection, button: NewButton) -> Result<()> {
    match diesel::insert_into(buttons::table)
        .values(&button)
        .execute(conn)
    {
        Ok(_) => Ok(()),
        Err(e) => Err(anyhow!(e)),
    }
}

pub fn update_button(conn: &mut SqliteConnection, id: i32, button: NewButton) -> Result<()> {
    match diesel::update(buttons::table)
        .set(&button)
        .filter(buttons::id.eq(id))
        .execute(conn)
    {
        Ok(_) => Ok(()),
        Err(e) => Err(anyhow!(e)),
    }
}

/// Sets only what a button does, leaving its state alone
pub fn set_button_action(
    conn: &mut SqliteConnection,
    id: i32,
    action: Action,
    target: &str,
) -> Result<Option<()>> {
    let changed = diesel::update(buttons::table)
        .set((
            buttons::action.eq(action),
            buttons::action_target.eq(target),
        ))
        .filter(buttons::id.eq(id))
        .execute(conn)?;
    Ok((changed > 0).then_some(()))
}

pub fn del_button(conn: &mut SqliteConnection, id: i32) -> Result<Option<()>> {
    match diesel::delete(buttons::table)
        .filter(buttons::id.eq(id))
        .execute(conn)
    {
        Ok(_) => Ok(Some(())),
        Err(NotFound) => Ok(None),
        Err(e) => Err(anyhow!(e)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conn() -> SqliteConnection {
        let mut conn = SqliteConnection::establish(":memory:").unwrap();
        run_migrations(&mut conn).unwrap();
        conn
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

    #[test]
    fn renaming_a_playlist_keeps_its_schedules() {
        let mut conn = conn();
        let id = playlist(&mut conn, "Evening");
        playlist(&mut conn, "Carols");
        new_schedule(
            &mut conn,
            NewSchedule {
                name: "Every night".into(),
                playlist_id: id,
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
            },
        )
        .unwrap();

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
}
