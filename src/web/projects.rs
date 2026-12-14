use std::sync::Arc;

use axum::{
    extract,
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;

use crate::{
    config::Config,
    db::models::Sequence,
    db::{self, models::NewSequencePlus},
    models::{
        BakedPlaylist, NeedsBaking, ProjectDocument, ProjectPlaylist, ProjectSummary, Status,
    },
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

/**
 * Whether a project needs baking, from its sequence, `<name>.fseq`, if there is one. The
 * fingerprints are the editor's: it saves the project's in it, and bakes with it. A project
 * or sequence from before they were kept doesn't have one, so it can't be said to have
 * changed.
 */
pub fn needs_baking(
    name: &str,
    fingerprint: Option<&str>,
    baked: Option<&Sequence>,
    layout_fingerprint: &str,
) -> Option<NeedsBaking> {
    let Some(baked) = baked.filter(|s| s.source_project.as_deref() == Some(name)) else {
        return Some(NeedsBaking::NeverBaked);
    };
    if let (Some(now), Some(then)) = (fingerprint, baked.project_fingerprint.as_deref()) {
        if now != then {
            return Some(NeedsBaking::Changed);
        }
    }
    (baked.layout_fingerprint.as_deref() != Some(layout_fingerprint))
        .then_some(NeedsBaking::LayoutChanged)
}

fn summarize_project(state: &mut State, layout_fingerprint: &str, name: &str) -> ProjectSummary {
    let cfg = &state.cfg;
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

    let fingerprint = value
        .as_ref()
        .and_then(|v| v.get("fingerprint"))
        .and_then(|v| v.as_str());
    // One that can't be read is as if it weren't there
    let baked = db::get_sequence(&mut state.db_conn, format!("{name}.fseq"))
        .ok()
        .flatten()
        .map(|(s, _)| s);

    ProjectSummary {
        name: name.to_string(),
        audio_clip_count,
        layer_count,
        duration_frames,
        step_time_ms,
        needs_baking: needs_baking(name, fingerprint, baked.as_ref(), layout_fingerprint),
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
    let mut state = state.lock();
    // As the bake does: without a layout, it bakes for an empty one
    let layout_fingerprint = match storage::read_layout(&state.cfg) {
        Ok(layout) => layout.unwrap_or_default().fingerprint(),
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };

    match storage::list_files(&state.cfg, StorageType::Projects) {
        Ok(files) => {
            let summaries: Vec<ProjectSummary> = files
                .iter()
                .map(|name| summarize_project(&mut state, &layout_fingerprint, name))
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
        (status = 404, description = "The project wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Projects"
)]
pub async fn del_project(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(name): extract::Path<String>,
) -> Response {
    let mut state = state.lock();

    match storage::del_file(&state.cfg, &name, StorageType::Projects) {
        Ok(true) => {}
        Ok(false) => return APIError::NotFound("Project".into()).into_response(),
        Err(e) => return APIError::UnexpectedError(e).into_response(),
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

#[cfg(test)]
mod tests {
    use super::*;

    fn baked(project: &str, fingerprint: Option<&str>, layout: &str) -> Sequence {
        Sequence {
            id: 1,
            name: format!("{project}.fseq"),
            timestamp: String::new(),
            step_time: 25,
            frames: 100,
            channels: 3,
            audio_track: None,
            source_project: Some(project.into()),
            channel_map_id: None,
            layout_fingerprint: Some(layout.into()),
            project_fingerprint: fingerprint.map(Into::into),
        }
    }

    #[test]
    fn a_project_with_no_sequence_has_never_been_baked() {
        assert_eq!(
            needs_baking("Show", Some("a"), None, "L"),
            Some(NeedsBaking::NeverBaked)
        );
        // A sequence that happens to have its name, but wasn't baked from it
        let mut uploaded = baked("Show", None, "L");
        uploaded.source_project = None;
        assert_eq!(
            needs_baking("Show", Some("a"), Some(&uploaded), "L"),
            Some(NeedsBaking::NeverBaked)
        );
    }

    #[test]
    fn one_baked_as_it_is_now_does_not_need_baking() {
        let seq = baked("Show", Some("a"), "L");
        assert_eq!(needs_baking("Show", Some("a"), Some(&seq), "L"), None);
    }

    #[test]
    fn one_changed_since_it_was_baked_does() {
        let seq = baked("Show", Some("a"), "L");
        assert_eq!(
            needs_baking("Show", Some("b"), Some(&seq), "L"),
            Some(NeedsBaking::Changed)
        );
    }

    #[test]
    fn so_does_one_baked_before_the_layout_changed() {
        let seq = baked("Show", Some("a"), "L");
        assert_eq!(
            needs_baking("Show", Some("a"), Some(&seq), "L2"),
            Some(NeedsBaking::LayoutChanged)
        );
    }

    #[test]
    fn without_a_fingerprint_it_cant_be_said_to_have_changed() {
        let old = baked("Show", None, "L");
        assert_eq!(needs_baking("Show", Some("a"), Some(&old), "L"), None);
        let seq = baked("Show", Some("a"), "L");
        assert_eq!(needs_baking("Show", None, Some(&seq), "L"), None);
    }
}
