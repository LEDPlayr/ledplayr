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

/// How the browser should treat a stored file
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Disposition {
    /// Use it in the page, such as an image or audio
    Inline,
    /// Save it, never show it
    Download,
}

/// Send a file from storage
///
/// Supports asking for part of a file, which browsers need to skip through
/// audio, and checking whether a copy the browser already has is up to date.
/// The file is never all in memory at once.
///
/// Stored files come from uploads and from other LEDPlayrs, so the browser is told
/// not to run anything in one, even one that's sent as the wrong type.
pub async fn send(
    path: &Path,
    mime: &Mime,
    disposition: Disposition,
    request: Request,
    name: &str,
) -> Response {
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

    let headers = response.headers_mut();
    // Files can be replaced, so always check before using a saved copy
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static("sandbox"),
    );
    if disposition == Disposition::Download {
        headers.insert(
            header::CONTENT_DISPOSITION,
            HeaderValue::from_static("attachment"),
        );
    }
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn headers(disposition: Disposition) -> axum::http::HeaderMap {
        let file = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(file.path(), "<script>alert(1)</script>").unwrap();
        let request = Request::builder().uri("/").body(Body::empty()).unwrap();
        let response = send(
            file.path(),
            &mime_guess::mime::TEXT_HTML,
            disposition,
            request,
            "File",
        )
        .await;
        assert_eq!(response.status(), StatusCode::OK);
        response.headers().clone()
    }

    #[tokio::test]
    async fn stored_files_cant_run_script() {
        for disposition in [Disposition::Inline, Disposition::Download] {
            let headers = headers(disposition).await;
            assert_eq!(headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
            assert_eq!(headers[header::CONTENT_SECURITY_POLICY], "sandbox");
        }
    }

    #[tokio::test]
    async fn downloads_are_saved_not_shown() {
        let download = headers(Disposition::Download).await;
        assert_eq!(download[header::CONTENT_DISPOSITION], "attachment");
        assert!(!headers(Disposition::Inline)
            .await
            .contains_key(header::CONTENT_DISPOSITION));
    }
}
