use std::sync::Arc;

use axum::{
    extract,
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;

use crate::{
    db::{self, models::NewSequencePlus},
    models::*,
    state::State,
    text,
    web::error::APIError,
};

/// List playlists
///
/// Every playlist, with what it plays
#[utoipa::path(
    get,
    path = "/api/playlists",
    responses(
        (status = 200, description = "Every playlist", body = [Playlist]),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Playlists"
)]
pub async fn list_playlists(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let conn = &mut state.lock().db_conn;
    let playlists = db::get_playlists(conn).and_then(|playlists| {
        playlists
            .iter()
            .filter_map(|p| db::get_playlist(conn, &p.name).transpose())
            .map(|p| p.map(to_playlist))
            .collect::<anyhow::Result<Vec<_>>>()
    });
    match playlists {
        Ok(playlists) => Json(playlists).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// A playlist as the API shows it
fn to_playlist((playlist, sequences): db::models::PlaylistAndSeq) -> Playlist {
    Playlist {
        entries: sequences
            .into_iter()
            .map(|s| PlaylistEntry {
                duration: Some((s.sequence.step_time * s.sequence.frames) as f32 / 1000.0),
                sequence: s.sequence.name,
                play_once: s.play_once,
                times: s.times,
                enabled: s.enabled,
            })
            .collect(),
        name: playlist.name,
        description: playlist.description,
        repeat: playlist.repeat,
        loop_count: playlist.loop_count,
        source_project: playlist.source_project,
    }
}

/// List playlists with ID
///
/// List the playlists with their ID
#[utoipa::path(
    get,
    path = "/api/playlists/numbered",
    responses(
        (status = 200, description = "List of available playlists", body = [NumberedPlaylist]),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Playlists"
)]
pub async fn list_playlists_numbered(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
) -> Response {
    let mut state = state.lock();

    match db::get_playlists(&mut state.db_conn) {
        Ok(playlists) => {
            let ret: Vec<NumberedPlaylist> = playlists
                .into_iter()
                .map(|p| NumberedPlaylist {
                    name: p.name,
                    id: p.id,
                })
                .collect();
            Json(ret).into_response()
        }
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Get a playlist
///
/// Read back a playlist
#[utoipa::path(
    get,
    path = "/api/playlist/{playlist}",
    params(
        ("playlist" = String, Path, description = "The name of the playlist")
    ),
    responses(
        (status = 200, description = "The requested playlist", body = Playlist),
        (status = 404, description = "The playlist wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Playlists"
)]
pub async fn get_playlist(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(playlist): extract::Path<String>,
) -> Response {
    let mut state = state.lock();

    match db::get_playlist(&mut state.db_conn, &playlist) {
        Ok(Some(playlist)) => Json(to_playlist(playlist)).into_response(),
        Ok(None) => APIError::NotFound(format!("Playlist '{playlist}'")).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// New playlist
///
/// Create a new playlist. A name that's taken is refused, where PUT replaces it.
#[utoipa::path(
    post,
    path = "/api/playlist",
    request_body(content = Playlist),
    responses(
        (status = 201, description = "The playlist was created", body = Status),
        (status = 422, description = "Incomplete playlist supplied", body = Status),
        (status = 409, description = "There's already a playlist with that name", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Playlists"
)]
pub async fn new_playlist(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    Json(playlist): Json<Playlist>,
) -> Response {
    save_playlist(state, playlist, true).await
}

/// Update a playlist
///
/// Create or update the given playlist. A different name in the body renames it, keeping
/// the schedules that play it.
#[utoipa::path(
    put,
    path = "/api/playlist/{playlist}",
    params(
        ("playlist" = String, Path, description = "The name of the playlist")
    ),
    request_body(content = Playlist),
    responses(
        (status = 200, description = "The requested playlist", body = Status),
        (status = 404, description = "There's no playlist to rename", body = Status),
        (status = 409, description = "It can't be renamed, as the name's taken", body = Status),
        (status = 422, description = "Incomplete playlist supplied", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Playlists"
)]
pub async fn update_playlist(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(playlist_name): extract::Path<String>,
    Json(mut playlist): Json<Playlist>,
) -> Response {
    // A different name in the body renames it, keeping the schedules that play it
    if playlist.name.is_empty() {
        playlist.name = playlist_name;
    } else if playlist.name != playlist_name {
        let renamed =
            db::rename_playlist(&mut state.lock().db_conn, &playlist_name, &playlist.name);
        match renamed {
            Ok(Some(())) => {}
            Ok(None) => return APIError::NotFound("Playlist".into()).into_response(),
            Err(e) => return APIError::Conflict(format!("{e:#}")).into_response(),
        }
    }
    save_playlist(state, playlist, false).await
}

/// Delete a playlist
///
/// Delete the given playlist
#[utoipa::path(
    delete,
    path = "/api/playlist/{playlist}",
    params(
        ("playlist" = String, Path, description = "The name of the playlist")
    ),
    responses(
        (status = 200, description = "The requested playlist was deleted", body = Status),
        (status = 404, description = "The playlist wasn't found", body = Status),
        (status = 409, description = "A schedule plays the playlist", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Playlists"
)]
pub async fn del_playlist(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(playlist_name): extract::Path<String>,
) -> Response {
    let mut state = state.lock();

    match db::schedules_with_playlist(&mut state.db_conn, &playlist_name) {
        Ok(schedules) if !schedules.is_empty() => {
            return APIError::Conflict(format!(
            "'{playlist_name}' is played by {} {}. Delete {} or give {} another playlist first.",
            if schedules.len() == 1 {
                "the schedule"
            } else {
                "the schedules"
            },
            text::quoted_list(&schedules),
            if schedules.len() == 1 { "it" } else { "them" },
            if schedules.len() == 1 { "it" } else { "them" },
        ))
            .into_response()
        }
        Ok(_) => (),
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    }

    match db::del_playlist(&mut state.db_conn, &playlist_name) {
        Ok(Some(_)) => APIError::Ok.into_response(),
        Ok(None) => APIError::NotFound(format!("Playlist '{playlist_name}'")).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Saves the playlist, refusing a name that's taken if `only_new`
async fn save_playlist(state: Arc<Mutex<State>>, playlist: Playlist, only_new: bool) -> Response {
    if playlist.name.is_empty() {
        return APIError::BadRequest("Name cannot be empty".into()).into_response();
    }

    let mut state = state.lock();

    // A playlist baked from a project plays what the project says
    let linked = match db::get_playlist(&mut state.db_conn, &playlist.name) {
        Ok(Some(_)) if only_new => {
            return APIError::Conflict(format!(
                "There's already a playlist called {}",
                playlist.name
            ))
            .into_response();
        }
        Ok(Some((p, entries))) if p.source_project.is_some() => Some(entries),
        Ok(_) => None,
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };
    let sequences = match linked {
        Some(entries) => entries
            .into_iter()
            .map(|s| NewSequencePlus {
                enabled: s.enabled,
                play_once: s.play_once,
                times: s.times,
                sequence: s.sequence.name,
            })
            .collect(),
        None => playlist
            .entries
            .into_iter()
            .map(|s| NewSequencePlus {
                enabled: s.enabled,
                play_once: s.play_once,
                times: s.times,
                sequence: s.sequence,
            })
            .collect(),
    };

    let new_playlist = db::models::NewPlaylist {
        name: playlist.name,
        description: playlist.description,
        repeat: playlist.repeat,
        loop_count: playlist.loop_count,
    };

    match db::new_playlist(&mut state.db_conn, (new_playlist, sequences)) {
        Ok(Some(_)) => APIError::Ok.into_response(),
        Ok(None) => APIError::NotFound("Playlist/Sequence".into()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Detach a playlist from its project
///
/// Makes a playlist baked from a project an ordinary one, which baking the project again
/// leaves alone. The next bake makes a new playlist.
#[utoipa::path(
    post,
    path = "/api/playlist/{playlist}/detach",
    params(
        ("playlist" = String, Path, description = "The name of the playlist")
    ),
    responses(
        (status = 200, description = "It's an ordinary playlist", body = Status),
        (status = 404, description = "The playlist wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Playlists"
)]
pub async fn detach_playlist(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(playlist_name): extract::Path<String>,
) -> Response {
    match db::detach_playlist(&mut state.lock().db_conn, &playlist_name) {
        Ok(Some(())) => APIError::Ok.into_response(),
        Ok(None) => APIError::NotFound("Playlist".into()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}
