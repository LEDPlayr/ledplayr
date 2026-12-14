use std::sync::Arc;

use axum::{
    extract,
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;

use serde_json::Value;

use crate::{
    db,
    models::*,
    state::State,
    storage::{self, StorageType},
    web::{error::APIError, stored_file},
};

/// List media files
///
/// List all media files
#[utoipa::path(
    get,
    path = "/api/media",
    responses(
        (status = 200, description = "The requested media files", body = Vec<String>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Media"
)]
pub async fn list_media(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let state = state.lock();

    match storage::list_files(&state.cfg, storage::StorageType::Media) {
        Ok(files) => Json(files).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Get a media file
///
/// Download/stream a media (audio) file - used by the sequence editor's
/// `<audio>` element to play a project's audio track in sync with the
/// timeline; not used by the server's own scheduled playback, which plays
/// audio locally via `crate::audio` instead.
#[utoipa::path(
    get,
    path = "/api/media/{filename}",
    params(
        ("filename" = String, Path, description = "The media file to download")
    ),
    responses(
        (status = 200, description = "The requested media file", body = inline(BinaryFile), content_type = "application/octet-stream"),
        (status = 404, description = "The media file wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Media"
)]
pub async fn get_media(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(filename): extract::Path<String>,
    request: extract::Request,
) -> Response {
    let path = storage::file_path(&state.lock().cfg, &filename, storage::StorageType::Media);
    match path {
        Ok(path) => {
            let mime = mime_guess::from_path(&filename).first_or_octet_stream();
            stored_file::send(&path, &mime, request, "Media").await
        }
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Delete a media file
///
/// Remove a media file
#[utoipa::path(
    delete,
    path = "/api/media/{filename}",
    params(
        ("filename" = String, Path, description = "The media file to delete")
    ),
    responses(
        (status = 200, description = "The media file was removed", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Media"
)]
pub async fn del_media(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(filename): extract::Path<String>,
) -> Response {
    let state = state.lock();

    match storage::del_file(&state.cfg, &filename, storage::StorageType::Media) {
        Ok(()) => APIError::Ok.into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// List audio files, with what plays them
///
/// Each media file, with its size and length, and the sequences and projects that play it
#[utoipa::path(
    get,
    path = "/api/media/details",
    responses(
        (status = 200, description = "Every media file", body = Vec<MediaDetails>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Media"
)]
pub async fn list_media_details(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
) -> Response {
    match media_details(&state) {
        Ok(details) => Json(details).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

fn media_details(state: &Mutex<State>) -> anyhow::Result<Vec<MediaDetails>> {
    let (files, sequences, projects) = {
        let mut state = state.lock();
        let mut files: Vec<(String, std::path::PathBuf)> =
            storage::list_files(&state.cfg, StorageType::Media)?
                .into_iter()
                .map(|name| {
                    let path = storage::file_path(&state.cfg, &name, StorageType::Media);
                    path.map(|p| (name, p))
                })
                .collect::<anyhow::Result<_>>()?;
        files.sort_by_key(|(name, _)| name.to_lowercase());
        let sequences = db::get_sequences(&mut state.db_conn)?;
        let projects: Vec<(String, Vec<String>)> =
            storage::list_files(&state.cfg, StorageType::Projects)?
                .into_iter()
                .map(|name| {
                    let audio = storage::read_file(&state.cfg, &name, StorageType::Projects)
                        .ok()
                        .flatten()
                        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
                        .map(|value| project_audio(&value))
                        .unwrap_or_default();
                    (name, audio)
                })
                .collect();
        (files, sequences, projects)
    };

    // Reading their lengths can take a moment, so not while holding up the player
    Ok(files
        .into_iter()
        .map(|(name, path)| {
            let mut playing: Vec<_> = sequences
                .iter()
                .filter(|s| s.audio_track.as_deref() == Some(name.as_str()))
                .collect();
            playing.sort_by_key(|s| s.name.to_lowercase());
            let baked_from = name
                .ends_with(".mixdown.wav")
                .then(|| playing.iter().find_map(|s| s.source_project.clone()))
                .flatten();
            let mut on_lanes: Vec<String> = projects
                .iter()
                .filter(|(_, audio)| audio.contains(&name))
                .map(|(project, _)| project.clone())
                .collect();
            on_lanes.sort_by_key(|p| p.to_lowercase());
            MediaDetails {
                bytes: std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0),
                seconds: seconds(&path),
                sequences: playing.iter().map(|s| s.name.clone()).collect(),
                projects: on_lanes,
                baked_from,
                name,
            }
        })
        .collect())
}

/// How long an audio file plays, if its header says
fn seconds(path: &std::path::Path) -> Option<f32> {
    use rodio::Source;
    let file = std::fs::File::open(path).ok()?;
    let decoder = rodio::Decoder::try_from(file).ok()?;
    decoder.total_duration().map(|d| d.as_secs_f32())
}

/// The audio files a project plays: its clips', or before it had clips, its one track
fn project_audio(project: &Value) -> Vec<String> {
    let clips = project.get("audio_clips").and_then(Value::as_array);
    let mut files: Vec<String> = match clips {
        Some(clips) => clips
            .iter()
            .filter_map(|c| c.get("file").and_then(Value::as_str))
            .map(String::from)
            .collect(),
        None => project
            .get("audio_track")
            .and_then(Value::as_str)
            .map(String::from)
            .into_iter()
            .collect(),
    };
    files.dedup();
    files
}

/// Makes the project play `to` wherever it played `from`. Returns whether it did.
fn rename_in_project(project: &mut Value, from: &str, to: &str) -> bool {
    let mut changed = false;
    let mut rename = |v: &mut Value| {
        if v.as_str() == Some(from) {
            *v = Value::from(to);
            changed = true;
        }
    };
    if let Some(clips) = project.get_mut("audio_clips").and_then(Value::as_array_mut) {
        for clip in clips {
            if let Some(file) = clip.get_mut("file") {
                rename(file);
            }
        }
    }
    if let Some(track) = project.get_mut("audio_track") {
        rename(track);
    }
    changed
}

/// Rename an audio file
///
/// Gives a media file another name, and the sequences and projects that play it play it
/// by that name
#[utoipa::path(
    post,
    path = "/api/media/{filename}/rename",
    params(
        ("filename" = String, Path, description = "The media file to rename")
    ),
    request_body(content = Rename),
    responses(
        (status = 200, description = "It was renamed", body = Status),
        (status = 400, description = "The new name can't be used", body = Status),
        (status = 404, description = "The media file wasn't found", body = Status),
        (status = 409, description = "There's already a file with the new name", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Media"
)]
pub async fn rename_media(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(filename): extract::Path<String>,
    Json(rename): Json<Rename>,
) -> Response {
    match rename_file(&mut state.lock(), &filename, rename.name.trim()) {
        Ok(()) => APIError::Ok.into_response(),
        Err(e) => e.into_response(),
    }
}

fn rename_file(state: &mut State, from: &str, to: &str) -> Result<(), APIError> {
    if !matches!(storage::get_dir(to), Some(StorageType::Media))
        || storage::check_filename(to).is_err()
    {
        return Err(APIError::BadRequest(format!(
            "'{to}' can't be used: give it a name ending in .mp3, .wav or .flac"
        )));
    }
    let old = storage::file_path(&state.cfg, from, StorageType::Media)?;
    let new = storage::file_path(&state.cfg, to, StorageType::Media)?;
    if !old.is_file() {
        return Err(APIError::NotFound("Media file".into()));
    }
    if new.exists() {
        return Err(APIError::Conflict(format!(
            "There's already a file called '{to}'"
        )));
    }
    std::fs::rename(&old, &new).map_err(anyhow::Error::from)?;
    db::rename_audio_track(&mut state.db_conn, from, to)?;
    for name in storage::list_files(&state.cfg, StorageType::Projects)? {
        let Some(bytes) = storage::read_file(&state.cfg, &name, StorageType::Projects)? else {
            continue;
        };
        let Ok(mut project) = serde_json::from_slice::<Value>(&bytes) else {
            continue;
        };
        if rename_in_project(&mut project, from, to) {
            let bytes = serde_json::to_vec(&project).map_err(anyhow::Error::from)?;
            storage::write_file(&state.cfg, &name, StorageType::Projects, &bytes)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn finds_a_projects_audio() {
        let clips = json!({"audio_clips": [{"file": "a.mp3"}, {"file": "b.wav"}]});
        assert_eq!(project_audio(&clips), ["a.mp3", "b.wav"]);
        // Before it had clips
        assert_eq!(project_audio(&json!({"audio_track": "a.mp3"})), ["a.mp3"]);
        assert!(project_audio(&json!({})).is_empty());
    }

    #[test]
    fn renames_a_projects_audio_wherever_it_is() {
        let mut project = json!({
            "audio_clips": [{"file": "a.mp3"}, {"file": "b.wav"}, {"file": "a.mp3"}],
        });
        assert!(rename_in_project(&mut project, "a.mp3", "c.mp3"));
        assert_eq!(project_audio(&project), ["c.mp3", "b.wav", "c.mp3"]);
        assert!(!rename_in_project(&mut project, "x.mp3", "y.mp3"));

        let mut old = json!({"audio_track": "a.mp3"});
        assert!(rename_in_project(&mut old, "a.mp3", "c.mp3"));
        assert_eq!(old["audio_track"], "c.mp3");
    }
}
