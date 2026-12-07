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
    models::{FileUpload, Status},
    state::State,
    storage::{self, StorageType},
    web::error::APIError,
};

/// Upload files
///
/// Accepts FSEQ sequences and audio files, and works out which is which.
///
/// A sequence has to be for the layout that was imported, as there's no other
/// way to tell which model each channel is for.
#[utoipa::path(
    post,
    path = "/api/upload",
    request_body(content_type = "multipart/form-data", content = FileUpload),
    responses(
        (status = 200, description = "File uploaded successfully", body = Status),
        (status = 400, description = "The file can't be used", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Upload"
)]
pub async fn file_upload(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    mut multipart: Multipart,
) -> Response {
    loop {
        let field = match multipart.next_field().await {
            Ok(Some(field)) => field,
            Ok(None) => return APIError::Ok.into_response(),
            Err(e) => return APIError::BadRequest(e.body_text()).into_response(),
        };
        let Some(filename) = field.file_name().map(String::from) else {
            continue;
        };
        if let Err(e) = save(&state, filename, field).await {
            return e.into_response();
        }
    }
}

async fn save(
    state: &Arc<Mutex<State>>,
    filename: String,
    mut field: Field<'_>,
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
        StorageType::Sequences => save_sequence(&mut state, &filename, file),
        _ => Ok(storage::keep_file(
            &state.cfg,
            file,
            &filename,
            storage_type,
        )?),
    }
}

fn save_sequence(state: &mut State, filename: &str, file: NamedTempFile) -> Result<(), APIError> {
    let bad_request = |e: String| APIError::BadRequest(format!("Can't use '{filename}': {e}"));

    let fseq = fseq::parser::parse(file.path()).map_err(|e| bad_request(e.to_string()))?;
    fseq.check_supported()
        .map_err(|e| bad_request(e.to_string()))?;

    let map = storage::read_layout(&state.cfg)?
        .and_then(|l| l.imported_channel_map)
        .ok_or_else(|| bad_request("the layout it was made for hasn't been imported".into()))?;
    if fseq.channel_count < map.channels_needed() {
        return Err(bad_request(format!(
            "it has {} channels, but the imported layout has {}",
            fseq.channel_count,
            map.channels_needed()
        )));
    }

    // Uploading a sequence again shouldn't lose its audio
    let audio_track = db::get_sequence(&mut state.db_conn, filename.into())?
        .and_then(|(sequence, _)| sequence.audio_track);
    let channel_map_id = db::save_channel_map(&mut state.db_conn, &map)?;

    storage::keep_file(&state.cfg, file, filename, StorageType::Sequences)?;
    db::save_sequence(
        &mut state.db_conn,
        NewSequence {
            audio_track,
            channel_map_id: Some(channel_map_id),
            ..NewSequence::new(filename, &fseq)
        },
        &fseq.variables,
    )?;

    Ok(())
}
