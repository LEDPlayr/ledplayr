use std::{collections::HashMap, io::Write, sync::Arc};

use anyhow::Context;
use axum::{
    body::Bytes,
    extract,
    http::{header, HeaderMap, HeaderName},
    response::{IntoResponse, Response},
    Json,
};
use ledplayr_layout::{ChannelMap, ControllerPlan};
use parking_lot::Mutex;

use crate::{
    db::{self, models::NewSequence},
    fseq,
    models::*,
    state::State,
    storage::{self, StorageType},
    text,
    web::error::APIError,
};

/// List all sequences
///
/// Every sequence, with what's known about it
#[utoipa::path(
    get,
    path = "/api/sequences",
    responses(
        (status = 200, description = "Every sequence", body = Vec<SequenceMeta>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sequences"
)]
pub async fn list_sequences(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let mut state = state.lock();

    let fingerprint = match storage::read_layout(&state.cfg) {
        Ok(layout) => layout.unwrap_or_default().fingerprint(),
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };
    match db::get_sequences_with_variables(&mut state.db_conn) {
        Ok(sequences) => Json(
            sequences
                .into_iter()
                .map(|(sequence, variables)| meta(sequence, variables, &fingerprint))
                .collect::<Vec<_>>(),
        )
        .into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// What's known about a sequence, given the layout's fingerprint now
fn meta(
    sequence: db::models::Sequence,
    variables: Vec<db::models::Variable>,
    fingerprint: &str,
) -> SequenceMeta {
    SequenceMeta {
        // Anything baked before fingerprints were saved might be out of date, too
        out_of_date: sequence.source_project.is_some()
            && sequence.layout_fingerprint.as_deref() != Some(fingerprint),
        name: sequence.name,
        step_time_ms: sequence.step_time as u32,
        frame_count: sequence.frames as u32,
        channel_count: sequence.channels as u32,
        variables: variables.into_iter().map(|v| (v.name, v.value)).collect(),
        audio_track: sequence.audio_track,
        source_project: sequence.source_project,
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

    match storage::read_file(&state.cfg, &filename, StorageType::Sequences) {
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
        (status = 409, description = "The sequence is in a playlist", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sequences"
)]
pub async fn del_sequence(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(filename): extract::Path<String>,
) -> Response {
    let mut state = state.lock();

    // Check before the file goes, as the playlists would be left pointing at nothing
    match db::playlists_with_sequence(&mut state.db_conn, &filename) {
        Ok(playlists) if !playlists.is_empty() => {
            return APIError::Conflict(format!(
                "'{filename}' is in {} {}. Take it out first.",
                if playlists.len() == 1 {
                    "the playlist"
                } else {
                    "the playlists"
                },
                text::quoted_list(&playlists)
            ))
            .into_response()
        }
        Ok(_) => (),
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    }

    if let Err(e) = storage::del_file(&state.cfg, &filename, StorageType::Sequences) {
        return APIError::UnexpectedError(e).into_response();
    }

    match db::del_sequence(&mut state.db_conn, &filename) {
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

    match db::get_sequence(&mut state.db_conn, &filename) {
        Ok(Some((sequence, variables))) => {
            let fingerprint = match storage::read_layout(&state.cfg) {
                Ok(layout) => layout.unwrap_or_default().fingerprint(),
                Err(e) => return APIError::UnexpectedError(e).into_response(),
            };
            Json(meta(sequence, variables, &fingerprint)).into_response()
        }
        Ok(None) => APIError::NotFound("Sequence".into()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// What a sequence needs to be copied
///
/// Its channel map, audio, and the project and layout it was baked from, for copying it
/// to another LEDPlayr
#[utoipa::path(
    get,
    path = "/api/sequence/{filename}/sync",
    params(
        ("filename" = String, Path, description = "The sequence")
    ),
    responses(
        (status = 200, description = "What it needs", body = SequenceSync),
        (status = 404, description = "The sequence wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sequences"
)]
pub async fn get_sequence_sync(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(filename): extract::Path<String>,
) -> Response {
    let mut state = state.lock();
    let seq = match db::get_sequence(&mut state.db_conn, &filename) {
        Ok(Some((seq, _))) => seq,
        Ok(None) => return APIError::NotFound("Sequence".into()).into_response(),
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };
    // Without a channel map of its own, it uses the imported layout's, as the player does
    let channel_map = match seq.channel_map_id.as_deref() {
        Some(id) => db::get_channel_map(&mut state.db_conn, id),
        None => storage::read_layout(&state.cfg).map(|l| l.and_then(|l| l.imported_channel_map)),
    };
    let channel_map = match channel_map {
        Ok(map) => map,
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };
    Json(SequenceSync {
        audio_track: seq.audio_track,
        source_project: seq.source_project,
        layout_fingerprint: seq.layout_fingerprint,
        project_fingerprint: seq.project_fingerprint,
        channel_map,
    })
    .into_response()
}

/// The most frames that can be asked for at once
const MAX_FRAMES: u32 = 2000;

/// Get some of a sequence's frames
///
/// Each frame has every light of every model, in the same order as the layout, so
/// frames from any sequence can be mixed with each other. Lights the sequence has no
/// data for are off. The layout's revision is in the `x-layout-revision` header.
#[utoipa::path(
    get,
    path = "/api/sequence/{filename}/frames",
    params(
        ("filename" = String, Path, description = "The sequence"),
        FrameRange
    ),
    responses(
        (status = 200, description = "The frames, one after another", body = inline(BinaryFile), content_type = "application/octet-stream"),
        (status = 400, description = "The sequence can't be read", body = Status),
        (status = 404, description = "The sequence wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sequences"
)]
pub async fn get_sequence_frames(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(filename): extract::Path<String>,
    extract::Query(range): extract::Query<FrameRange>,
    headers: HeaderMap,
) -> Response {
    let (data, revision) = match frames(&state, &filename, range) {
        Ok(frames) => frames,
        Err(e) => return e.into_response(),
    };

    // Lights that don't change from one frame to the next compress very well, which
    // matters most when the editor fetches a whole song from a Pi over Wi-Fi
    let gzip = headers
        .get(header::ACCEPT_ENCODING)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(',').any(|e| e.trim().starts_with("gzip")));
    let (data, encoding) = if gzip {
        let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        match encoder.write_all(&data).and_then(|()| encoder.finish()) {
            Ok(compressed) => (compressed, "gzip"),
            Err(e) => return APIError::UnexpectedError(e.into()).into_response(),
        }
    } else {
        (data, "identity")
    };

    (
        [
            (header::CONTENT_TYPE, "application/octet-stream".to_string()),
            (
                HeaderName::from_static("x-layout-revision"),
                revision.to_string(),
            ),
            (header::CONTENT_ENCODING, encoding.to_string()),
            (header::VARY, "accept-encoding".to_string()),
        ],
        data,
    )
        .into_response()
}

fn frames(
    state: &Mutex<State>,
    filename: &str,
    range: FrameRange,
) -> Result<(Vec<u8>, u64), APIError> {
    let (layout, map, mut fseq) = {
        let mut state = state.lock();
        let (sequence, _) = db::get_sequence(&mut state.db_conn, filename)?
            .ok_or_else(|| APIError::NotFound("Sequence".into()))?;
        let layout = storage::read_layout(&state.cfg)?.unwrap_or_default();
        let map = match &sequence.channel_map_id {
            Some(id) => db::get_channel_map(&mut state.db_conn, id)?,
            None => layout.imported_channel_map.clone(),
        }
        .ok_or_else(|| {
            APIError::BadRequest("There's nothing to say which models this is for".into())
        })?;
        let fseq = storage::read_sequence(&state.cfg, filename)?
            .ok_or_else(|| APIError::NotFound("Sequence".into()))?;
        (layout, map, fseq)
    };
    fseq.check_supported()
        .map_err(|e| APIError::BadRequest(e.to_string()))?;

    // Reading can take a while, so it's done without holding up the player
    let plan = ControllerPlan::whole_layout(&layout, &map);
    let end = range
        .start
        .saturating_add(range.count.min(MAX_FRAMES))
        .min(fseq.frame_count);
    let mut data = Vec::with_capacity(end.saturating_sub(range.start) as usize * plan.len());
    for frame in range.start..end {
        let channels = fseq.get_frame(frame)?.unwrap_or_default();
        data.extend(plan.apply(&channels));
    }
    Ok((data, layout.revision))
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
    request_body = UpdateSequence,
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
    Json(update): Json<UpdateSequence>,
) -> Response {
    let mut state = state.lock();

    match db::set_audio_track(&mut state.db_conn, &filename, update.audio_track) {
        Ok(Some(_)) => APIError::Ok.into_response(),
        Ok(None) => APIError::NotFound("Sequence".into()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Bake a sequence-editor project into a playable sequence
///
/// The body is every frame's channels, one frame after another. Each frame has
/// every node of every model, in the same order as the layout.
#[utoipa::path(
    post,
    path = "/api/sequence/{filename}/bake",
    params(
        ("filename" = String, Path, description = "The filename to save the baked sequence as"),
        BakeOptions
    ),
    request_body(content = inline(BinaryFile), content_type = "application/octet-stream"),
    responses(
        (status = 200, description = "The sequence was baked and saved", body = Status),
        (status = 400, description = "The frames don't match the layout", body = Status),
        (status = 409, description = "The layout has changed since the frames were rendered", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sequences"
)]
pub async fn bake_sequence(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(filename): extract::Path<String>,
    extract::Query(options): extract::Query<BakeOptions>,
    frames: Bytes,
) -> Response {
    match bake(&state, &filename, options, &frames) {
        Ok(()) => APIError::Ok.into_response(),
        Err(e) => e.into_response(),
    }
}

fn bake(
    state: &Mutex<State>,
    filename: &str,
    options: BakeOptions,
    frames: &[u8],
) -> Result<(), APIError> {
    if !filename.ends_with(".fseq") {
        return Err(APIError::BadRequest(
            "The filename must end in .fseq".into(),
        ));
    }

    let layout = storage::read_layout(&state.lock().cfg)?.unwrap_or_default();
    if layout.revision != options.layout_revision {
        return Err(APIError::Conflict(
            "The layout has changed. Reload the project and bake it again.".into(),
        ));
    }

    let map = ChannelMap::packed(&layout.models);
    // This can take a while, so don't hold up the player by keeping the lock
    let data = fseq::writer::write(
        map.channels_needed(),
        options.step_time_ms,
        &HashMap::new(),
        frames,
    )
    .map_err(|e| APIError::BadRequest(e.to_string()))?;

    let mut state = state.lock();
    storage::write_file(&state.cfg, filename, StorageType::Sequences, &data)?;
    let fseq = storage::read_sequence(&state.cfg, filename)?
        .context("The sequence disappeared while it was being saved")?;

    let channel_map_id = db::save_channel_map(&mut state.db_conn, &map)?;
    db::save_sequence(
        &mut state.db_conn,
        NewSequence {
            audio_track: options.audio_track,
            source_project: options.source_project,
            channel_map_id: Some(channel_map_id),
            layout_fingerprint: Some(layout.fingerprint()),
            project_fingerprint: options.project_fingerprint,
            ..NewSequence::new(filename, &fseq)
        },
        &fseq.variables,
    )?;

    Ok(())
}
