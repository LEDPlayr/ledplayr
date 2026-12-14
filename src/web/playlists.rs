use axum::{extract, Json};
use diesel::{Connection, SqliteConnection};

use crate::{
    db::{self, models::NewSequencePlus},
    models::*,
    text,
    web::{
        error::{ok, APIError, Found, Reply},
        AppState,
    },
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
pub async fn list_playlists(extract::State(state): AppState) -> Reply<Vec<Playlist>> {
    let conn = &mut state.db.lock();
    let playlists = db::get_playlists(conn)?
        .iter()
        .filter_map(|p| db::get_playlist(conn, &p.name).transpose())
        .map(|p| p.map(to_playlist))
        .collect::<anyhow::Result<_>>()?;
    Ok(Json(playlists))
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
    extract::State(state): AppState,
) -> Reply<Vec<NumberedPlaylist>> {
    let playlists = db::get_playlists(&mut state.db.lock())?;
    Ok(Json(
        playlists
            .into_iter()
            .map(|p| NumberedPlaylist {
                name: p.name,
                id: p.id,
            })
            .collect(),
    ))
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
    extract::State(state): AppState,
    extract::Path(playlist): extract::Path<String>,
) -> Reply<Playlist> {
    let found = db::get_playlist(&mut state.db.lock(), &playlist)?;
    Ok(Json(to_playlist(
        found.found(&format!("Playlist '{playlist}'"))?,
    )))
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
        (status = 400, description = "A sequence it names isn't there", body = Status),
        (status = 409, description = "There's already a playlist with that name", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Playlists"
)]
pub async fn new_playlist(
    extract::State(state): AppState,
    Json(playlist): Json<Playlist>,
) -> Reply<Status> {
    save_playlist(&mut state.db.lock(), playlist, true)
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
        (status = 400, description = "A sequence it names isn't there", body = Status),
        (status = 409, description = "It can't be renamed, as the name's taken", body = Status),
        (status = 422, description = "Incomplete playlist supplied", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Playlists"
)]
pub async fn update_playlist(
    extract::State(state): AppState,
    extract::Path(playlist_name): extract::Path<String>,
    Json(mut playlist): Json<Playlist>,
) -> Reply<Status> {
    // A different name in the body renames it, keeping the schedules that play it. It's
    // one step, so a save that fails leaves the old name. Taking another's name is a 409.
    state.db.lock().transaction(|conn| {
        if playlist.name.is_empty() {
            playlist.name = playlist_name;
        } else if playlist.name != playlist_name {
            db::rename_playlist(conn, &playlist_name, &playlist.name)?.found("Playlist")?;
        }
        save_playlist(conn, playlist, false)
    })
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
    extract::State(state): AppState,
    extract::Path(playlist_name): extract::Path<String>,
) -> Reply<Status> {
    let conn = &mut *state.db.lock();

    let schedules = db::schedules_with_playlist(conn, &playlist_name)?;
    if !schedules.is_empty() {
        let one = schedules.len() == 1;
        let them = if one { "it" } else { "them" };
        return Err(APIError::Conflict(format!(
            "'{playlist_name}' is played by {} {}. Delete {them} or give {them} another playlist first.",
            if one { "the schedule" } else { "the schedules" },
            text::quoted_list(&schedules),
        )));
    }

    db::del_playlist(conn, &playlist_name)?.found(&format!("Playlist '{playlist_name}'"))?;
    ok()
}

/// Saves the playlist, refusing a name that's taken if `only_new`
fn save_playlist(conn: &mut SqliteConnection, playlist: Playlist, only_new: bool) -> Reply<Status> {
    if playlist.name.is_empty() {
        return Err(APIError::BadRequest("Name cannot be empty".into()));
    }

    // A playlist baked from a project plays what the project says
    let linked = match db::get_playlist(conn, &playlist.name)? {
        Some(_) if only_new => {
            return Err(APIError::Conflict(format!(
                "There's already a playlist called {}",
                playlist.name
            )));
        }
        Some((p, entries)) if p.source_project.is_some() => Some(entries),
        _ => None,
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

    // A sequence that isn't there is a 400, which changes nothing
    db::new_playlist(conn, (new_playlist, sequences))?;
    ok()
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
    extract::State(state): AppState,
    extract::Path(playlist_name): extract::Path<String>,
) -> Reply<Status> {
    db::detach_playlist(&mut state.db.lock(), &playlist_name)?.found("Playlist")?;
    ok()
}
