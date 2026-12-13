use std::{io::ErrorKind, path::Path};

use axum::{
    body::Body,
    extract::Request,
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};
use mime_guess::Mime;
use tower_http::services::ServeFile;

use crate::web::error::APIError;

/// Send a file from storage
///
/// Supports asking for part of a file, which browsers need to skip through
/// audio, and checking whether a copy the browser already has is up to date.
/// The file is never all in memory at once.
pub async fn send(path: &Path, mime: &Mime, request: Request, name: &str) -> Response {
    let mut response = match ServeFile::new_with_mime(path, mime).try_call(request).await {
        Ok(response) if response.status() == StatusCode::NOT_FOUND => {
            return APIError::NotFound(name.into()).into_response()
        }
        Ok(response) => response.map(Body::new),
        Err(e) if e.kind() == ErrorKind::NotFound => {
            return APIError::NotFound(name.into()).into_response()
        }
        Err(e) => return APIError::UnexpectedError(e.into()).into_response(),
    };

    // Files can be replaced, so always check before using a saved copy
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    response
}
