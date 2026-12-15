use std::{
    collections::HashMap,
    io::{BufReader, BufWriter, Seek, Write},
};

use anyhow::Context;
use axum::{
    body::Body,
    extract,
    http::{header, HeaderMap, HeaderName},
    response::{IntoResponse, Response},
    Json,
};
use futures_util::StreamExt;
use ledplayr_layout::{ChannelMap, ControllerPlan, Layout};
use tempfile::NamedTempFile;

use crate::{
    db::{self, models::NewSequence},
    fseq,
    models::*,
    state::State,
    storage::{self, StorageType},
    text,
    web::{
        error::{ok, APIError, Found, Reply},
        stored_file::{self, Disposition},
        AppState,
    },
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
pub async fn list_sequences(extract::State(state): AppState) -> Reply<Vec<SequenceMeta>> {
    let fingerprint = storage::read_layout(&state.cfg)?
        .unwrap_or_default()
        .fingerprint();
    let sequences = db::get_sequences_with_variables(&mut state.db.lock())?;
    Ok(Json(
        sequences
            .into_iter()
            .map(|(sequence, variables)| meta(sequence, variables, &fingerprint))
            .collect(),
    ))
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
    extract::State(state): AppState,
    extract::Path(filename): extract::Path<String>,
    request: extract::Request,
) -> Result<Response, APIError> {
    // Sequences can be large, so they're sent a piece at a time
    let path = storage::file_path(&state.cfg, &filename, StorageType::Sequences)?;
    let mime = mime_guess::mime::APPLICATION_OCTET_STREAM;
    Ok(stored_file::send(&path, &mime, Disposition::Inline, request, "Sequence").await)
}

/// Delete a sequence
///
/// Remove a sequence file
#[utoipa::path(
    delete,
    path = "/api/sequence/{filename}",
    params(
        ("filename" = String, Path, description = "The sequence to remove")
    ),
    responses(
        (status = 200, description = "The sequence was removed", body = Status),
        (status = 404, description = "There's no sequence of that name", body = Status),
        (status = 409, description = "The sequence is in a playlist", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sequences"
)]
pub async fn del_sequence(
    extract::State(state): AppState,
    extract::Path(filename): extract::Path<String>,
) -> Reply<Status> {
    let row = {
        let conn = &mut *state.db.lock();
        // Check before it goes, as the playlists would be left pointing at nothing
        let playlists = db::playlists_with_sequence(conn, &filename)?;
        if !playlists.is_empty() {
            return Err(APIError::Conflict(format!(
                "'{filename}' is in {} {}. Take it out first.",
                text::plural(playlists.len(), "the playlist", "the playlists"),
                text::quoted_list(&playlists)
            )));
        }
        db::del_sequence(conn, &filename)?.is_some()
    };
    storage::del_file(&state.cfg, &filename, StorageType::Sequences)?;
    row.then_some(()).found("Sequence")?;
    ok()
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
    extract::State(state): AppState,
    extract::Path(filename): extract::Path<String>,
) -> Reply<SequenceMeta> {
    let (sequence, variables) =
        db::get_sequence(&mut state.db.lock(), &filename)?.found("Sequence")?;
    let fingerprint = storage::read_layout(&state.cfg)?
        .unwrap_or_default()
        .fingerprint();
    Ok(Json(meta(sequence, variables, &fingerprint)))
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
    extract::State(state): AppState,
    extract::Path(filename): extract::Path<String>,
) -> Reply<SequenceSync> {
    let (seq, _) = db::get_sequence(&mut state.db.lock(), &filename)?.found("Sequence")?;
    // Without a channel map of its own, it uses the imported layout's, as the player does
    let channel_map = match seq.channel_map_id.as_deref() {
        Some(id) => db::get_channel_map(&mut state.db.lock(), id)?,
        None => storage::read_layout(&state.cfg)?.and_then(|l| l.imported_channel_map),
    };
    Ok(Json(SequenceSync {
        audio_track: seq.audio_track,
        source_project: seq.source_project,
        layout_fingerprint: seq.layout_fingerprint,
        project_fingerprint: seq.project_fingerprint,
        channel_map,
    }))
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
    extract::State(state): AppState,
    extract::Path(filename): extract::Path<String>,
    extract::Query(range): extract::Query<FrameRange>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, APIError> {
    // Lights that don't change from one frame to the next compress very well, which
    // matters most when the editor fetches a whole song from a Pi over Wi-Fi
    let gzip = headers
        .get(header::ACCEPT_ENCODING)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(',').any(|e| e.trim().starts_with("gzip")));
    // Reading and compressing can take a while, so not on the threads that answer requests
    let (data, revision, encoding) = tokio::task::spawn_blocking(move || {
        let (data, revision) = frames(&state, &filename, range)?;
        if !gzip {
            return Ok::<_, APIError>((data, revision, "identity"));
        }
        let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        encoder.write_all(&data)?;
        Ok((encoder.finish()?, revision, "gzip"))
    })
    .await??;

    Ok((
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
    ))
}

fn frames(state: &State, filename: &str, range: FrameRange) -> Result<(Vec<u8>, u64), APIError> {
    let (layout, map, mut fseq) = {
        let (sequence, _) = db::get_sequence(&mut state.db.lock(), filename)?.found("Sequence")?;
        let layout = storage::read_layout(&state.cfg)?.unwrap_or_default();
        let map = match &sequence.channel_map_id {
            Some(id) => db::get_channel_map(&mut state.db.lock(), id)?,
            None => layout.imported_channel_map.clone(),
        }
        .ok_or_else(|| {
            APIError::BadRequest("There's nothing to say which models this is for".into())
        })?;
        let fseq = storage::read_sequence(&state.cfg, filename)?.found("Sequence")?;
        (layout, map, fseq)
    };
    fseq.check_supported()
        .map_err(|e| APIError::BadRequest(e.to_string()))?;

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
    extract::State(state): AppState,
    extract::Path(filename): extract::Path<String>,
    Json(update): Json<UpdateSequence>,
) -> Reply<Status> {
    db::set_audio_track(&mut state.db.lock(), &filename, update.audio_track)?.found("Sequence")?;
    ok()
}

/// The most a bake's frames can be: a long, high-resolution show
const MAX_BAKE_BYTES: u64 = 1 << 30;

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
        (status = 413, description = "The frames are more than 1 GB", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sequences"
)]
pub async fn bake_sequence(
    extract::State(state): AppState,
    extract::Path(filename): extract::Path<String>,
    extract::Query(options): extract::Query<BakeOptions>,
    frames: Body,
) -> Reply<Status> {
    if !filename.ends_with(".fseq") {
        return Err(APIError::BadRequest(
            "The filename must end in .fseq".into(),
        ));
    }

    let layout = storage::read_layout(&state.cfg)?.unwrap_or_default();
    if layout.revision != options.layout_revision {
        return Err(APIError::Conflict(
            "The layout has changed. Reload the project and bake it again.".into(),
        ));
    }
    let map = ChannelMap::packed(&layout.models);

    // A long show can be most of a gigabyte, so it's kept in a file, not in memory
    let (frames, length) = receive(&state, frames, map.channels_needed()).await?;

    // Writing a long sequence can take a while, so not on the threads that answer requests
    tokio::task::spawn_blocking(move || {
        bake(&state, &filename, options, &layout, &map, frames, length)
    })
    .await??;
    ok()
}

/// The frames, saved to a file as they arrive, and how long they are
async fn receive(
    state: &State,
    body: Body,
    channels: u32,
) -> Result<(NamedTempFile, u64), APIError> {
    let mut file = storage::new_file(&state.cfg)?;
    let mut length: u64 = 0;
    let mut out = BufWriter::new(file.as_file_mut());
    let mut stream = body.into_data_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk
            .map_err(|e| APIError::BadRequest(format!("The frames didn't all arrive: {e}")))?;
        length += chunk.len() as u64;
        if length > MAX_BAKE_BYTES {
            return Err(APIError::TooLarge(format!(
                "The frames are more than {} MB",
                MAX_BAKE_BYTES >> 20
            )));
        }
        out.write_all(&chunk).context("Couldn't save the frames")?;
    }
    out.flush().context("Couldn't save the frames")?;
    drop(out);

    let whole = channels > 0 && length > 0 && length.is_multiple_of(u64::from(channels));
    if !whole {
        return Err(APIError::BadRequest(format!(
            "The frames don't have the layout's {channels} channels"
        )));
    }
    file.rewind().context("Couldn't read the frames")?;
    Ok((file, length))
}

fn bake(
    state: &State,
    filename: &str,
    options: BakeOptions,
    layout: &Layout,
    map: &ChannelMap,
    frames: NamedTempFile,
    length: u64,
) -> Result<(), APIError> {
    let mut temp = storage::new_file(&state.cfg)?;
    let mut out = BufWriter::new(temp.as_file_mut());
    fseq::writer::write_to(
        map.channels_needed(),
        options.step_time_ms,
        &HashMap::new(),
        BufReader::new(frames.as_file()),
        length,
        &mut out,
    )?;
    out.flush().context("Couldn't save the sequence")?;
    drop(out);
    drop(frames);

    storage::keep_file(&state.cfg, temp, filename, StorageType::Sequences)?;
    let fseq = storage::read_sequence(&state.cfg, filename)?
        .context("The sequence disappeared while it was being saved")?;

    let conn = &mut *state.db.lock();
    let channel_map_id = db::save_channel_map(conn, map)?;
    db::save_sequence(
        conn,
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
