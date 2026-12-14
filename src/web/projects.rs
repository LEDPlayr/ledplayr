use std::sync::Arc;

use axum::{
    extract,
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;

use crate::{
    config::Config,
    db::{self, models::NewSequencePlus},
    models::{BakedPlaylist, ProjectDocument, ProjectPlaylist, ProjectSummary, Status},
    state::State,
    storage::{self, StorageType},
    web::error::APIError,
};

/// Reads and parses one project file into a `ProjectSummary`, tolerating
/// any field being absent or the document failing to parse as JSON at all
/// (defaults to an otherwise-empty summary) - a listing page showing "no
/// audio track, 0 layers" for one malformed file beats the whole listing
/// erroring out.
/// Every project, as its saved JSON, by name. Ones that can't be read are left out.
pub fn read_projects(cfg: &Config) -> anyhow::Result<Vec<(String, serde_json::Value)>> {
    let mut projects: Vec<_> = storage::list_files(cfg, StorageType::Projects)?
        .into_iter()
        .filter_map(|name| {
            let bytes = storage::read_file(cfg, &name, StorageType::Projects).ok()??;
            let value = serde_json::from_slice(&bytes).ok()?;
            Some((name, value))
        })
        .collect();
    projects.sort_by_key(|(name, _)| name.to_lowercase());
    Ok(projects)
}

fn summarize_project(cfg: &Config, name: &str) -> ProjectSummary {
    let value = storage::read_file(cfg, name, StorageType::Projects)
        .ok()
        .flatten()
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok());

    // A present `audio_clips` array is counted directly; a project that
    // still only has the legacy single `audio_track` string (no
    // `audio_clips` yet) reports 1, matching what the frontend's
    // `normalizeProject` would synthesize from it on load.
    let audio_clip_count = value
        .as_ref()
        .and_then(|v| v.get("audio_clips"))
        .map_or_else(
            || {
                value
                    .as_ref()
                    .and_then(|v| v.get("audio_track"))
                    .and_then(|v| v.as_str())
                    .map(|_| 1)
                    .unwrap_or(0)
            },
            |clips| clips.as_array().map(Vec::len).unwrap_or(0),
        );

    let layer_count = value
        .as_ref()
        .and_then(|v| v.get("layers"))
        .and_then(|v| v.as_array())
        .map(Vec::len)
        .unwrap_or(0);

    let duration_frames = value
        .as_ref()
        .and_then(|v| v.get("duration_frames"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;

    let step_time_ms = value
        .as_ref()
        .and_then(|v| v.get("step_time_ms"))
        .and_then(|v| v.as_u64())
        .unwrap_or(25) as u32;

    ProjectSummary {
        name: name.to_string(),
        audio_clip_count,
        layer_count,
        duration_frames,
        step_time_ms,
    }
}

/// List all sequence-editor projects
///
/// List a summary of every saved sequence-editor project (name, audio
/// track, layer count, duration) - not the full documents, which are
/// frontend-shaped and only meaningful once opened in the editor.
#[utoipa::path(
    get,
    path = "/api/projects",
    responses(
        (status = 200, description = "The list of saved projects", body = Vec<ProjectSummary>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Projects"
)]
pub async fn list_projects(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let state = state.lock();

    match storage::list_files(&state.cfg, StorageType::Projects) {
        Ok(files) => {
            let summaries: Vec<ProjectSummary> = files
                .iter()
                .map(|name| summarize_project(&state.cfg, name))
                .collect();
            Json(summaries).into_response()
        }
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Get a sequence-editor project
///
/// Fetch the raw JSON document for a saved project
#[utoipa::path(
    get,
    path = "/api/project/{name}",
    params(
        ("name" = String, Path, description = "The project's filename")
    ),
    responses(
        (status = 200, description = "The requested project", body = ProjectDocument),
        (status = 404, description = "The project wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Projects"
)]
pub async fn get_project(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(name): extract::Path<String>,
) -> Response {
    let state = state.lock();

    match storage::read_file(&state.cfg, &name, StorageType::Projects) {
        Ok(Some(data)) => match serde_json::from_slice::<serde_json::Value>(&data) {
            Ok(value) => Json(value).into_response(),
            Err(e) => APIError::UnexpectedError(e.into()).into_response(),
        },
        Ok(None) => APIError::NotFound("Project".into()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Save a sequence-editor project
///
/// Create or overwrite the raw JSON document for a project
#[utoipa::path(
    put,
    path = "/api/project/{name}",
    params(
        ("name" = String, Path, description = "The project's filename")
    ),
    request_body(content = ProjectDocument),
    responses(
        (status = 200, description = "The project was saved", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Projects"
)]
pub async fn save_project(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(name): extract::Path<String>,
    Json(value): Json<serde_json::Value>,
) -> Response {
    let state = state.lock();

    let bytes = match serde_json::to_vec(&value) {
        Ok(b) => b,
        Err(e) => return APIError::UnexpectedError(e.into()).into_response(),
    };

    match storage::write_file(&state.cfg, &name, StorageType::Projects, &bytes) {
        Ok(_) => APIError::Ok.into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Delete a sequence-editor project
///
/// Remove a saved project document
#[utoipa::path(
    delete,
    path = "/api/project/{name}",
    params(
        ("name" = String, Path, description = "The project's filename")
    ),
    responses(
        (status = 200, description = "The project was removed", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Projects"
)]
pub async fn del_project(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(name): extract::Path<String>,
) -> Response {
    let mut state = state.lock();

    if let Err(e) = storage::del_file(&state.cfg, &name, StorageType::Projects) {
        return APIError::UnexpectedError(e).into_response();
    }
    // Its playlist is still played by schedules, so it stays, as an ordinary one
    match db::detach_project_playlists(&mut state.db_conn, &name) {
        Ok(()) => APIError::Ok.into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Update a project's playlist
///
/// After a project with chapters is baked, makes its playlist play the chapters' sequences,
/// making the playlist if there isn't one. Sequences of chapters that have gone are
/// deleted, unless another playlist plays them.
#[utoipa::path(
    put,
    path = "/api/project/{name}/playlist",
    params(
        ("name" = String, Path, description = "The project's filename")
    ),
    request_body(content = ProjectPlaylist),
    responses(
        (status = 200, description = "The playlist is up to date", body = BakedPlaylist),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Projects"
)]
pub async fn set_project_playlist(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(name): extract::Path<String>,
    Json(baked): Json<ProjectPlaylist>,
) -> Response {
    match update_playlist(&mut state.lock(), &name, baked) {
        Ok(result) => Json(result).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

fn update_playlist(
    state: &mut State,
    project: &str,
    baked: ProjectPlaylist,
) -> anyhow::Result<BakedPlaylist> {
    let create = !baked.chapters.is_empty();
    let entries = if create {
        baked
            .chapters
            .into_iter()
            .map(|c| NewSequencePlus {
                enabled: true,
                play_once: c.play_once,
                times: c.times,
                sequence: c.sequence,
            })
            .collect()
    } else {
        vec![NewSequencePlus {
            enabled: true,
            play_once: true,
            times: 1,
            sequence: baked.sequence.clone(),
        }]
    };
    let linked = db::set_project_playlist(&mut state.db_conn, project, entries, create)?;

    let mut removed = Vec::new();
    for name in linked.dropped {
        let playing = state.playing.as_ref().is_some_and(|p| p.sequence == name);
        let ours = db::get_sequence(&mut state.db_conn, name.clone())?
            .is_some_and(|(s, _)| s.source_project.as_deref() == Some(project));
        let unused = db::playlists_with_sequence(&mut state.db_conn, &name)?.is_empty();
        if name == baked.sequence || playing || !ours || !unused {
            continue;
        }
        storage::del_file(&state.cfg, &name, StorageType::Sequences)?;
        db::del_sequence(&mut state.db_conn, name.clone())?;
        removed.push(name);
    }

    Ok(BakedPlaylist {
        playlist: linked.name,
        removed,
    })
}
