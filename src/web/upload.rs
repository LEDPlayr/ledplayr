use std::io::Write;

use anyhow::{Context, Result};
use axum::extract::{self, multipart::Field, Multipart};
use tempfile::NamedTempFile;

use crate::{
    db::{self, models::NewSequence},
    fseq,
    models::{FileUpload, SequenceSync, Status},
    state::State,
    storage::{self, StorageType},
    web::{
        error::{ok, APIError, Reply},
        AppState, Shared,
    },
};

/// Upload files
///
/// Accepts FSEQ sequences and audio files, and works out which is which.
///
/// A sequence has to be for the layout that was imported, as there's no other
/// way to tell which model each channel is for. Another LEDPlayr copying a sequence
/// sends a `sequence` field before it, a `SequenceSync` as JSON, saying which channels
/// are which and what else it needs. A sequence that's playing can't be replaced.
#[utoipa::path(
    post,
    path = "/api/upload",
    request_body(content_type = "multipart/form-data", content = FileUpload),
    responses(
        (status = 200, description = "File uploaded successfully", body = Status),
        (status = 400, description = "The file can't be used", body = Status),
        (status = 413, description = "The file is too big", body = Status),
        (status = 409, description = "The sequence is playing", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Upload"
)]
pub async fn file_upload(
    extract::State(state): AppState,
    mut multipart: Multipart,
) -> Reply<Status> {
    // What another LEDPlayr says about the sequence that comes next
    let mut sync: Option<SequenceSync> = None;
    while let Some(field) = multipart.next_field().await? {
        let Some(filename) = field.file_name().map(String::from) else {
            if field.name() == Some("sequence") {
                let text = field.text().await?;
                sync = Some(serde_json::from_str(&text).map_err(|e| {
                    APIError::BadRequest(format!("The sequence field isn't valid: {e}"))
                })?);
            }
            continue;
        };
        save(&state, filename, field, sync.take()).await?;
    }
    ok()
}

async fn save(
    state: &Shared,
    filename: String,
    mut field: Field<'_>,
    sync: Option<SequenceSync>,
) -> Result<(), APIError> {
    let Some(storage_type) = storage::get_dir(&filename) else {
        return Err(APIError::BadRequest("Unrecognized file type".into()));
    };

    // Check the upload before it replaces anything
    let mut file = storage::new_file(&state.cfg)?;
    while let Some(chunk) = field.chunk().await? {
        file.write_all(&chunk).context("Couldn't save the upload")?;
    }

    tracing::info!("Uploaded {storage_type}: {filename}");
    match storage_type {
        // Reading a long sequence can take a while, so not on the threads that answer requests
        StorageType::Sequences => {
            let state = state.clone();
            tokio::task::spawn_blocking(move || save_sequence(&state, &filename, file, sync))
                .await?
        }
        _ => Ok(storage::keep_file(
            &state.cfg,
            file,
            &filename,
            storage_type,
        )?),
    }
}

fn save_sequence(
    state: &State,
    filename: &str,
    file: NamedTempFile,
    sync: Option<SequenceSync>,
) -> Result<(), APIError> {
    let bad_request = |e: String| APIError::BadRequest(format!("Can't use '{filename}': {e}"));

    if (state.player.lock().playing.as_ref()).is_some_and(|p| p.sequence == filename) {
        return Err(APIError::Conflict(
            "It's playing. Stop it, then try again.".into(),
        ));
    }

    let fseq = fseq::parser::parse(file.path()).map_err(|e| bad_request(e.to_string()))?;
    fseq.check_supported()
        .map_err(|e| bad_request(e.to_string()))?;

    let map = match sync.as_ref().and_then(|s| s.channel_map.clone()) {
        Some(map) => map,
        None => storage::read_layout(&state.cfg)?
            .and_then(|l| l.imported_channel_map)
            .ok_or_else(|| bad_request("the layout it was made for hasn't been imported".into()))?,
    };
    if fseq.channel_count < map.channels_needed() {
        return Err(bad_request(format!(
            "it has {} channels, but the imported layout has {}",
            fseq.channel_count,
            map.channels_needed()
        )));
    }

    // Uploading a sequence again shouldn't lose its audio, unless another LEDPlayr
    // says what it should be
    let (audio_track, source_project, layout_fingerprint, project_fingerprint) = match sync {
        Some(s) => (
            s.audio_track,
            s.source_project,
            s.layout_fingerprint,
            s.project_fingerprint,
        ),
        None => (
            db::get_sequence(&mut state.db.lock(), filename)?
                .and_then(|(sequence, _)| sequence.audio_track),
            None,
            None,
            None,
        ),
    };
    storage::keep_file(&state.cfg, file, filename, StorageType::Sequences)?;
    let conn = &mut *state.db.lock();
    let channel_map_id = db::save_channel_map(conn, &map)?;
    db::save_sequence(
        conn,
        NewSequence {
            audio_track,
            source_project,
            layout_fingerprint,
            project_fingerprint,
            channel_map_id: Some(channel_map_id),
            ..NewSequence::new(filename, &fseq)
        },
        &fseq.variables,
    )?;

    Ok(())
}
