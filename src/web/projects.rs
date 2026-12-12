use std::sync::Arc;

use axum::{
    extract,
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;

use crate::{
    config::Config,
    models::{ProjectDocument, ProjectSummary, Status},
    state::State,
    storage::{self, StorageType},
    web::error::APIError,
};

/// Reads and parses one project file into a `ProjectSummary`, tolerating
/// any field being absent or the document failing to parse as JSON at all
/// (defaults to an otherwise-empty summary) - a listing page showing "no
/// audio track, 0 layers" for one malformed file beats the whole listing
/// erroring out.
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
    let state = state.lock();

    match storage::del_file(&state.cfg, &name, StorageType::Projects) {
        Ok(_) => APIError::Ok.into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}
