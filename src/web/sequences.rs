use std::sync::Arc;

use axum::{
    extract,
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;

use crate::{db, fseq, models::*, state::State, storage, web::error::APIError};

/// List all sequences
///
/// List all sequence files
#[utoipa::path(
    get,
    path = "/api/sequences",
    responses(
        (status = 200, description = "The requested sequence", body = Vec<String>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sequences"
)]
pub async fn list_sequences(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let mut state = state.lock();

    match db::get_sequences(&mut state.db_conn) {
        Ok(seqs) => Json(seqs.into_iter().map(|s| s.name).collect::<Vec<String>>()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Get a sequence
///
/// Download a sequence file
#[utoipa::path(
    get,
    path = "/api/sequence/{filename}",
    params(
        ("filename" = String, Path, description = "The sequence to download")
    ),
    responses(
        (status = 200, description = "The requested sequence", body = inline(BinaryFile), content_type = "application/octet-stream"),
        (status = 404, description = "The sequence wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sequences"
)]
pub async fn get_sequence(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(filename): extract::Path<String>,
) -> Response {
    let state = state.lock();

    match storage::read_file(&state.cfg, &filename, storage::StorageType::Sequences) {
        Ok(Some(data)) => data.into_response(),
        Ok(None) => APIError::NotFound("Sequence".into()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Delete a sequence
///
/// Remove a sequence file
#[utoipa::path(
    delete,
    path = "/api/sequence/{filename}",
    params(
        ("filename" = String, Path, description = "The sequence to download")
    ),
    responses(
        (status = 200, description = "The sequence was removed", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sequences"
)]
pub async fn del_sequence(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(filename): extract::Path<String>,
) -> Response {
    let mut state = state.lock();

    if let Err(e) = storage::del_file(&state.cfg, &filename, storage::StorageType::Sequences) {
        return APIError::UnexpectedError(e).into_response();
    }

    match db::del_sequence(&mut state.db_conn, filename) {
        Ok(Some(_)) => APIError::Ok.into_response(),
        Ok(None) => APIError::NotFound("Sequence".into()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Get a sequence's metadata
///
/// Get the metadata belonging to a sequence
#[utoipa::path(
    get,
    path = "/api/sequence/{filename}/meta",
    params(
        ("filename" = String, Path, description = "The sequence to download")
    ),
    responses(
        (status = 200, description = "The requested sequence", body = SequenceMeta),
        (status = 404, description = "The sequence wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sequences"
)]
pub async fn get_sequence_meta(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(filename): extract::Path<String>,
) -> Response {
    let mut state = state.lock();

    match db::get_sequence(&mut state.db_conn, filename) {
        Ok(Some((seq, vars))) => Json(SequenceMeta {
            name: seq.name,
            id: seq.timestamp,
            step_time: seq.step_time as u8,
            num_frames: seq.frames as u32,
            channel_count: seq.channels as u32,
            variables: vars.into_iter().map(|v| (v.name, v.value)).collect(),
            audio_track: seq.audio_track,
        })
        .into_response(),
        Ok(None) => APIError::NotFound("Sequence".into()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Update a sequence
///
/// Update sequence metadata
#[utoipa::path(
    put,
    path = "/api/sequence/{filename}",
    params(
        ("filename" = String, Path, description = "The sequence to update")
    ),
    request_body = db::models::UpdateSequence,
    responses(
        (status = 200, description = "The sequence was updated", body = Status),
        (status = 404, description = "The sequence wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sequences"
)]
pub async fn update_sequence(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(filename): extract::Path<String>,
    Json(update): Json<db::models::UpdateSequence>,
) -> Response {
    let mut state = state.lock();

    match db::update_sequence(&mut state.db_conn, filename, update) {
        Ok(Some(_)) => APIError::Ok.into_response(),
        Ok(None) => APIError::NotFound("Sequence".into()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Bake a sequence-editor project into a playable sequence
///
/// Accepts the fully-rendered raw channel data for every frame (produced
/// client-side by the sequence editor) and writes it out as a normal `.fseq`
/// file, indistinguishable to the rest of the app from one uploaded from
/// xLights.
#[utoipa::path(
    post,
    path = "/api/sequence/{filename}/bake",
    params(
        ("filename" = String, Path, description = "The filename to save the baked sequence as")
    ),
    request_body(content = BakeRequest),
    responses(
        (status = 200, description = "The sequence was baked and saved", body = Status),
        (status = 400, description = "frame_data didn't match frame_count * channel_count", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sequences"
)]
pub async fn bake_sequence(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(filename): extract::Path<String>,
    Json(req): Json<BakeRequest>,
) -> Response {
    let expected_len = (req.frame_count * req.channel_count) as usize;
    if req.frame_data.len() != expected_len {
        return APIError::BadRequest(format!(
            "frame_data length {} didn't match frame_count * channel_count ({})",
            req.frame_data.len(),
            expected_len
        ))
        .into_response();
    }

    let bytes = match fseq::writer::write(
        req.channel_count,
        req.frame_count,
        req.step_time_ms,
        &req.variables,
        &req.frame_data,
    ) {
        Ok(b) => b,
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };

    let mut state = state.lock();

    if let Err(e) = storage::upload_file(
        &state.cfg,
        &filename,
        storage::StorageType::Sequences,
        bytes,
    ) {
        return APIError::UnexpectedError(e).into_response();
    }

    let meta = match storage::read_sequence_meta(&state.cfg, &filename) {
        Ok(Some(meta)) => meta,
        Ok(None) => {
            return APIError::UnexpectedError(anyhow::anyhow!("Just-written sequence not found"))
                .into_response()
        }
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };

    if let Err(e) = db::new_sequence(&mut state.db_conn, meta) {
        return APIError::UnexpectedError(e).into_response();
    }

    let update = db::models::UpdateSequence {
        audio_track: req.audio_track,
        source_project: req.source_project,
    };
    match db::update_sequence(&mut state.db_conn, filename, update) {
        Ok(_) => APIError::Ok.into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}
