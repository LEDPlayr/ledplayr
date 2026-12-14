use axum::{
    http::{header, Method, StatusCode, Uri},
    response::{Html, IntoResponse, Response},
};
use rust_embed::Embed;

#[derive(Embed)]
#[folder = "web/build"]
struct StaticAssets;

static INDEX_HTML: &str = "index.html";

use super::error::APIError;

/// Handle static files from the rust_embed
///
/// Applies logic to serve the asset directory as a SPA. Anything that isn't the web
/// app, such as an API path that isn't there, is a 404 rather than the app's page.
pub async fn static_handler(method: Method, uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');

    if path == "api" || path.starts_with("api/") {
        return APIError::NotFound(format!("{method} /{path}")).into_response();
    }
    if method != Method::GET && method != Method::HEAD {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }

    if path.is_empty() || path == INDEX_HTML {
        return index_html().await;
    }

    match StaticAssets::get(path) {
        Some(content) => {
            let mime = mime_guess::from_path(path).first_or_octet_stream();

            ([(header::CONTENT_TYPE, mime.as_ref())], content.data).into_response()
        }
        None => {
            if path.contains('.') {
                return not_found().await;
            }

            index_html().await
        }
    }
}

/// Handle access to index.html
async fn index_html() -> Response {
    match StaticAssets::get(INDEX_HTML) {
        Some(content) => Html(content.data).into_response(),
        None => not_found().await,
    }
}

/// Basic 404 page
async fn not_found() -> Response {
    (StatusCode::NOT_FOUND, "404").into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn only_the_web_app_is_served_as_the_web_app() {
        let status = |method: Method, path: &'static str| async move {
            static_handler(method, Uri::from_static(path))
                .await
                .status()
        };
        assert_eq!(
            status(Method::DELETE, "/api/scene/x").await,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            status(Method::GET, "/api/nothing").await,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            status(Method::POST, "/sequences").await,
            StatusCode::METHOD_NOT_ALLOWED
        );
        // Pages are the app's, whether or not it's been built for the tests
        assert_ne!(
            status(Method::GET, "/sequences").await,
            StatusCode::METHOD_NOT_ALLOWED
        );
    }
}
