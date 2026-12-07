use std::sync::Arc;

use axum::{
    extract,
    http::header,
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;

use crate::{models::*, state::State, storage, web::error::APIError};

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
) -> Response {
    let state = state.lock();

    match storage::read_file(&state.cfg, &filename, storage::StorageType::Media) {
        Ok(Some(data)) => {
            let mime = mime_guess::from_path(&filename).first_or_octet_stream();
            ([(header::CONTENT_TYPE, mime.as_ref())], data).into_response()
        }
        Ok(None) => APIError::NotFound("Media".into()).into_response(),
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
