use std::{collections::HashMap, sync::Arc};

use axum::{
    extract,
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;

use crate::{
    attention::{self, Problem},
    db,
    models::*,
    patterns::TestSpec,
    state::State,
    storage,
    web::error::APIError,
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
pub async fn get_status(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let state = state.lock();

    Json(state.player_status.clone()).into_response()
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
pub async fn get_now_playing(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let mut state = state.lock();
    let now = chrono::Local::now().naive_local();
    let upcoming = match upcoming_shows(&mut state.db_conn, now) {
        Ok(shows) => shows,
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };
    let playing = state.playing.as_ref();
    let duration = playing.map(|p| p.step_time * p.frame_count);
    Json(NowPlaying {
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
    })
    .into_response()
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
pub async fn get_attention(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let mut state = state.lock();
    let mut facts = || -> anyhow::Result<_> {
        let layout = storage::read_layout(&state.cfg)?;
        let schedules = db::get_schedules(&mut state.db_conn)?;
        let mut playlists = Vec::new();
        for playlist in db::get_playlists(&mut state.db_conn)? {
            playlists.extend(db::get_playlist(&mut state.db_conn, playlist.name)?);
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
    let (layout, schedules, playlists, buttons, projects) = match facts() {
        Ok(facts) => facts,
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };
    let cfg = &state.cfg;
    let exists = |name: &str, media: bool| {
        let kind = if media {
            storage::StorageType::Media
        } else {
            storage::StorageType::Sequences
        };
        storage::file_path(cfg, name, kind).is_ok_and(|p| p.is_file())
    };
    Json(attention::check(&attention::Facts {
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
    }))
    .into_response()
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
pub async fn start_scheduler(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let ctrl;
    {
        let state = state.lock();
        ctrl = state.player_ctrl.clone();
    }

    if let Err(e) = ctrl.send(PlayerState::Schedule).await {
        tracing::error!("Could not start player: {e}");
        return APIError::UnexpectedError(e.into()).into_response();
    }

    APIError::Ok.into_response()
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
pub async fn stop(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let ctrl;
    {
        let state = state.lock();
        ctrl = state.player_ctrl.clone();
    }

    if let Err(e) = ctrl.send(PlayerState::Stop).await {
        tracing::error!("Could not stop player: {e}");
        return APIError::UnexpectedError(e.into()).into_response();
    }

    APIError::Ok.into_response()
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
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    Json(test_spec): Json<TestSpec>,
) -> Response {
    let ctrl;
    {
        let state = state.lock();
        ctrl = state.player_ctrl.clone();
    }

    if let Err(e) = ctrl.send(PlayerState::Test(test_spec)).await {
        tracing::error!("Could not start tests: {e}");
        return APIError::UnexpectedError(e.into()).into_response();
    }

    APIError::Ok.into_response()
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
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(sequence): extract::Path<String>,
) -> Response {
    let found = db::get_sequence(&mut state.lock().db_conn, sequence.clone());
    match found {
        Ok(Some(_)) => start(&state, PlayerState::Sequence(sequence)).await,
        Ok(None) => APIError::NotFound("Sequence".into()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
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
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(playlist): extract::Path<String>,
) -> Response {
    let found = db::get_playlist(&mut state.lock().db_conn, playlist.clone());
    match found {
        Ok(Some(_)) => start(&state, PlayerState::Playlist(playlist)).await,
        Ok(None) => APIError::NotFound("Playlist".into()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

async fn start(state: &Arc<Mutex<State>>, next: PlayerState) -> Response {
    let ctrl = state.lock().player_ctrl.clone();
    if let Err(e) = ctrl.send(next).await {
        tracing::error!("Could not start player: {e}");
        return APIError::UnexpectedError(e.into()).into_response();
    }

    APIError::Ok.into_response()
}
