use std::collections::HashMap;

use axum::{extract, Json};
use parking_lot::Mutex;

use crate::{
    attention::{self, Problem},
    db,
    models::*,
    patterns::TestSpec,
    state::State,
    storage,
    web::{
        error::{ok, Found, Reply},
        AppState,
    },
};

/// Get the player status
#[utoipa::path(
    get,
    path = "/api/player",
    responses(
        (status = 200, description = "Status of the scheduler", body = PlayerStatus),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Player"
)]
pub async fn get_status(extract::State(state): AppState) -> Json<PlayerStatus> {
    Json(state.lock().player_status.clone())
}

/// What's playing
///
/// What the player is doing, and the sequence it's playing, with how far through it is
#[utoipa::path(
    get,
    path = "/api/player/now",
    responses(
        (status = 200, description = "What's playing", body = NowPlaying),
    ),
    tag = "Player"
)]
pub async fn get_now_playing(extract::State(state): AppState) -> Reply<NowPlaying> {
    let mut state = state.lock();
    let now = chrono::Local::now().naive_local();
    let upcoming = upcoming_shows(&mut state.db_conn, now)?;
    let playing = state.playing.as_ref();
    let duration = playing.map(|p| p.step_time * p.frame_count);
    Ok(Json(NowPlaying {
        status: state.player_status.clone(),
        playlist: playing.and_then(|p| p.playlist.clone()),
        sequence: playing.map(|p| p.sequence.clone()),
        elapsed_ms: playing
            .zip(duration)
            .map(|(p, d)| p.started.elapsed().min(d).as_millis() as u64),
        duration_ms: duration.map(|d| d.as_millis() as u64),
        loop_number: playing.map(|p| p.loop_number),
        loop_count: playing.and_then(|p| p.loop_count),
        until: playing
            .and_then(|p| p.until)
            .map(|t| t.format("%H:%M").to_string()),
        next_sequence: playing.and_then(|p| p.next_sequence.clone()),
        today: now.format("%Y-%m-%d").to_string(),
        upcoming,
    }))
}

/// What needs attention
///
/// Anything that would stop the show looking right, each with where it's put right
#[utoipa::path(
    get,
    path = "/api/player/attention",
    responses(
        (status = 200, description = "What needs attention, if anything", body = Vec<Problem>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Player"
)]
pub async fn get_attention(extract::State(state): AppState) -> Reply<Vec<Problem>> {
    let mut state = state.lock();
    let mut facts = || -> anyhow::Result<_> {
        let layout = storage::read_layout(&state.cfg)?;
        let schedules = db::get_schedules(&mut state.db_conn)?;
        let mut playlists = Vec::new();
        for playlist in db::get_playlists(&mut state.db_conn)? {
            playlists.extend(db::get_playlist(&mut state.db_conn, &playlist.name)?);
        }
        let buttons = db::get_buttons(&mut state.db_conn)?;
        let projects: HashMap<String, String> = super::projects::read_projects(&state.cfg)?
            .into_iter()
            .filter_map(|(name, project)| {
                Some((name, project.get("fingerprint")?.as_str()?.to_owned()))
            })
            .collect();
        Ok((layout, schedules, playlists, buttons, projects))
    };
    let (layout, schedules, playlists, buttons, projects) = facts()?;
    let cfg = &state.cfg;
    let exists = |name: &str, media: bool| {
        let kind = if media {
            storage::StorageType::Media
        } else {
            storage::StorageType::Sequences
        };
        storage::file_path(cfg, name, kind).is_ok_and(|p| p.is_file())
    };
    Ok(Json(attention::check(&attention::Facts {
        now: chrono::Local::now(),
        status: &state.player_status,
        layout: layout.as_ref(),
        schedules: &schedules,
        playlists: &playlists,
        unreachable: &state.unreachable,
        exists: &exists,
        buttons: &buttons,
        receivers: cfg.receivers.as_deref().unwrap_or_default(),
        open: &state.buttons.open,
        projects: &projects,
    })))
}

/// The shows the scheduler will start next, with their playlists' names
fn upcoming_shows(
    conn: &mut diesel::SqliteConnection,
    now: chrono::NaiveDateTime,
) -> anyhow::Result<Vec<UpcomingShow>> {
    let schedules = db::get_schedules(conn)?;
    let playlists = db::get_playlists(conn)?;
    let format = |t: chrono::NaiveDateTime| t.format("%Y-%m-%dT%H:%M").to_string();
    Ok(crate::schedule::upcoming(&schedules, now)
        .into_iter()
        .map(|s| UpcomingShow {
            playlist: playlists
                .iter()
                .find(|p| p.id == s.playlist_id)
                .map_or_else(|| "a missing playlist".into(), |p| p.name.clone()),
            schedule: s.schedule,
            start: format(s.start),
            end: format(s.end),
        })
        .collect())
}

/// Start the player scheduling
#[utoipa::path(
    post,
    path = "/api/player/schedule",
    responses(
        (status = 200, description = "Player started ok", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Player"
)]
pub async fn start_scheduler(extract::State(state): AppState) -> Reply<Status> {
    send(&state, PlayerState::Schedule, "Could not start player").await
}

/// Stop the player
#[utoipa::path(
    post,
    path = "/api/player/stop",
    responses(
        (status = 200, description = "Player stopped ok", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Player"
)]
pub async fn stop(extract::State(state): AppState) -> Reply<Status> {
    send(&state, PlayerState::Stop, "Could not stop player").await
}

/// Run LED test patterns
#[utoipa::path(
    post,
    path = "/api/player/test",
    request_body(content = TestSpec),
    responses(
        (status = 200, description = "Tests started ok", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Player"
)]
pub async fn run_test(
    extract::State(state): AppState,
    Json(test_spec): Json<TestSpec>,
) -> Reply<Status> {
    send(
        &state,
        PlayerState::Test(test_spec),
        "Could not start tests",
    )
    .await
}

/// Play a single sequence
#[utoipa::path(
    post,
    path = "/api/player/sequence/{sequence}",
    params(
        ("sequence" = String, Path, description = "The sequence to play")
    ),
    responses(
        (status = 200, description = "Player started ok", body = Status),
        (status = 404, description = "The sequence wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Player"
)]
pub async fn run_sequence(
    extract::State(state): AppState,
    extract::Path(sequence): extract::Path<String>,
) -> Reply<Status> {
    db::get_sequence(&mut state.lock().db_conn, &sequence)?.found("Sequence")?;
    send(
        &state,
        PlayerState::Sequence(sequence),
        "Could not start player",
    )
    .await
}

/// Play a single playlist
#[utoipa::path(
    post,
    path = "/api/player/playlist/{playlist}",
    params(
        ("playlist" = String, Path, description = "The playlist to play")
    ),
    responses(
        (status = 200, description = "Player started ok", body = Status),
        (status = 404, description = "The playlist wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Player"
)]
pub async fn run_playlist(
    extract::State(state): AppState,
    extract::Path(playlist): extract::Path<String>,
) -> Reply<Status> {
    db::get_playlist(&mut state.lock().db_conn, &playlist)?.found("Playlist")?;
    send(
        &state,
        PlayerState::Playlist(playlist),
        "Could not start player",
    )
    .await
}

/// Asks the player to do something, logging `failed` if it can't be asked
async fn send(state: &Mutex<State>, next: PlayerState, failed: &str) -> Reply<Status> {
    let ctrl = state.lock().player_ctrl.clone();
    if let Err(e) = ctrl.send(next).await {
        tracing::error!("{failed}: {e}");
        return Err(anyhow::Error::from(e).into());
    }
    ok()
}
