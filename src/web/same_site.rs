//! Refuses changes asked for by other websites.
//!
//! Browsers let any page send some requests to another site without asking it first:
//! POSTs with no body, or with a form or plain text. Without this, a page open in a
//! browser on the same network could start and stop shows, upload files, or give a
//! button a new key.
//!
//! Requests from programs rather than browsers, such as another LEDPlayr syncing,
//! `ledplayr-import`, buttons and `curl`, carry neither header checked here, so they're
//! let through.

use axum::{
    extract::Request,
    http::{header, HeaderMap, Method},
    middleware::Next,
    response::{IntoResponse, Response},
};

use super::error::APIError;

/// Refuses a change that a browser says came from another site
pub async fn refuse_other_sites(request: Request, next: Next) -> Response {
    if changes(request.method()) && from_another_site(request.headers()) {
        return APIError::Forbidden("Changes can't be made from another website".into())
            .into_response();
    }
    next.run(request).await
}

fn changes(method: &Method) -> bool {
    !matches!(*method, Method::GET | Method::HEAD | Method::OPTIONS)
}

/// Whether the browser says the request came from a page on another site.
///
/// `Sec-Fetch-Site` says so directly, but browsers only send it to secure addresses,
/// such as HTTPS or localhost. Elsewhere, such as `http://192.168.1.10`, the page's
/// address is in `Origin`, which browsers send with every POST, PUT and DELETE.
fn from_another_site(headers: &HeaderMap) -> bool {
    if let Some(site) = headers.get("sec-fetch-site") {
        // "none" is the person typing the address or using a bookmark
        return !matches!(site.as_bytes(), b"same-origin" | b"none");
    }
    let Some(origin) = headers.get(header::ORIGIN) else {
        return false;
    };
    let host = headers.get(header::HOST).map(|h| h.as_bytes());
    // An origin is "scheme://host[:port]", or "null" for a page with no address
    let origin_host = origin
        .to_str()
        .ok()
        .and_then(|o| o.split_once("://"))
        .map(|(_, host)| host.as_bytes());
    origin_host.is_none() || origin_host != host
}

#[cfg(test)]
mod tests {
    use axum::http::HeaderValue;

    use super::*;

    fn headers(pairs: &[(&'static str, &'static str)]) -> HeaderMap {
        let mut headers = HeaderMap::new();
        for (name, value) in pairs {
            headers.insert(*name, HeaderValue::from_static(value));
        }
        headers
    }

    #[test]
    fn other_sites_are_refused() {
        for site in ["cross-site", "same-site"] {
            assert!(from_another_site(&headers(&[
                ("sec-fetch-site", site),
                ("origin", "http://ledplayr.local"),
                ("host", "ledplayr.local"),
            ])));
        }
        assert!(from_another_site(&headers(&[
            ("origin", "https://evil.example"),
            ("host", "192.168.1.10:3000"),
        ])));
        // The same machine on another port is another site
        assert!(from_another_site(&headers(&[
            ("origin", "http://192.168.1.10:8000"),
            ("host", "192.168.1.10:3000"),
        ])));
        assert!(from_another_site(&headers(&[
            ("origin", "null"),
            ("host", "192.168.1.10:3000"),
        ])));
    }

    #[test]
    fn the_web_app_and_programs_are_let_through() {
        // The web app, where Sec-Fetch-Site is sent
        assert!(!from_another_site(&headers(&[
            ("sec-fetch-site", "same-origin"),
            ("origin", "http://localhost:5173"),
            ("host", "192.168.1.10:3000"),
        ])));
        // The web app on a plain HTTP address, where it isn't
        assert!(!from_another_site(&headers(&[
            ("origin", "http://192.168.1.10:3000"),
            ("host", "192.168.1.10:3000"),
        ])));
        // Another LEDPlayr, the import tool, a button or curl
        assert!(!from_another_site(&headers(&[(
            "host",
            "192.168.1.10:3000"
        )])));
    }

    #[test]
    fn only_changes_are_checked() {
        assert!(!changes(&Method::GET));
        assert!(!changes(&Method::HEAD));
        assert!(changes(&Method::POST));
        assert!(changes(&Method::PUT));
        assert!(changes(&Method::DELETE));
    }
}
