use std::{io::Write, sync::Arc};

use anyhow::{Context, Result};
use axum::{
    extract::{self, multipart::Field, Multipart},
    response::{IntoResponse, Response},
};
use parking_lot::Mutex;
use tempfile::NamedTempFile;

use crate::{
    db::{self, models::NewSequence},
    fseq,
    models::{FileUpload, SequenceSync, Status},
    state::State,
    storage::{self, StorageType},
    web::error::APIError,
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
        (status = 409, description = "The sequence is playing", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Upload"
)]
pub async fn file_upload(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    mut multipart: Multipart,
) -> Response {
    // What another LEDPlayr says about the sequence that comes next
    let mut sync: Option<SequenceSync> = None;
    loop {
        let field = match multipart.next_field().await {
            Ok(Some(field)) => field,
            Ok(None) => return APIError::Ok.into_response(),
            Err(e) => return APIError::BadRequest(e.body_text()).into_response(),
        };
        let Some(filename) = field.file_name().map(String::from) else {
            if field.name() == Some("sequence") {
                let text = match field.text().await {
                    Ok(text) => text,
                    Err(e) => return APIError::BadRequest(e.body_text()).into_response(),
                };
                match serde_json::from_str(&text) {
                    Ok(s) => sync = Some(s),
                    Err(e) => {
                        return APIError::BadRequest(format!("The sequence field isn't valid: {e}"))
                            .into_response()
                    }
                }
            }
            continue;
        };
        if let Err(e) = save(&state, filename, field, sync.take()).await {
            return e.into_response();
        }
    }
}

async fn save(
    state: &Arc<Mutex<State>>,
    filename: String,
    mut field: Field<'_>,
    sync: Option<SequenceSync>,
) -> Result<(), APIError> {
    let Some(storage_type) = storage::get_dir(&filename) else {
        return Err(APIError::BadRequest("Unrecognized file type".into()));
    };

    // Check the upload before it replaces anything
    let mut file = storage::new_file(&state.lock().cfg)?;
    while let Some(chunk) = field
        .chunk()
        .await
        .map_err(|e| APIError::BadRequest(e.body_text()))?
    {
        file.write_all(&chunk).context("Couldn't save the upload")?;
    }

    let mut state = state.lock();
    tracing::info!("Uploaded {storage_type}: {filename}");
    match storage_type {
        StorageType::Sequences => save_sequence(&mut state, &filename, file, sync),
        _ => Ok(storage::keep_file(
            &state.cfg,
            file,
            &filename,
            storage_type,
        )?),
    }
}

fn save_sequence(
    state: &mut State,
    filename: &str,
    file: NamedTempFile,
    sync: Option<SequenceSync>,
) -> Result<(), APIError> {
    let bad_request = |e: String| APIError::BadRequest(format!("Can't use '{filename}': {e}"));

    if state
        .playing
        .as_ref()
        .is_some_and(|p| p.sequence == filename)
    {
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
            db::get_sequence(&mut state.db_conn, filename.into())?
                .and_then(|(sequence, _)| sequence.audio_track),
            None,
            None,
            None,
        ),
    };
    let channel_map_id = db::save_channel_map(&mut state.db_conn, &map)?;

    storage::keep_file(&state.cfg, file, filename, StorageType::Sequences)?;
    db::save_sequence(
        &mut state.db_conn,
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
