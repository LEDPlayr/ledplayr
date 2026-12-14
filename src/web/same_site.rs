//! Refuses requests from other websites.
//!
//! **Other names.** A website can make its own name lead to LEDPlayr's address once its
//! page has loaded, which is called DNS rebinding. The page's requests then look like
//! they're from LEDPlayr itself, so it could read and change anything. So LEDPlayr only
//! answers to the names it's really reached by: an IP address, `localhost`, a `.local`
//! name, its hostname, or a name in the config's `[web] hosts`.
//!
//! **Changes from other sites.**
//! Browsers let any page send some requests to another site without asking it first:
//! POSTs with no body, or with a form or plain text. Without this, a page open in a
//! browser on the same network could start and stop shows, upload files, or give a
//! button a new key.
//!
//! Requests from programs rather than browsers, such as another LEDPlayr syncing,
//! `ledplayr-import`, buttons and `curl`, carry neither header checked here, so they're
//! let through.

use std::{net::IpAddr, sync::Arc};

use axum::{
    extract::{Request, State},
    http::{header, HeaderMap, Method},
    middleware::Next,
    response::{IntoResponse, Response},
};

use super::error::APIError;
use crate::config::Config;

/// The names, other than addresses, `localhost` and `.local` ones, that LEDPlayr answers to
#[derive(Debug, Clone)]
pub struct KnownHosts(Vec<String>);

impl KnownHosts {
    /// The machine's hostname, and the names in the config
    pub fn new(cfg: &Config) -> Self {
        let hostname = rustix::system::uname()
            .nodename()
            .to_string_lossy()
            .into_owned();
        let configured = cfg.web.as_ref().and_then(|w| w.hosts.clone());
        Self::with(std::iter::once(hostname).chain(configured.into_iter().flatten()))
    }

    fn with(names: impl IntoIterator<Item = String>) -> Self {
        Self(names.into_iter().map(|n| normalise(&n)).collect())
    }

    /// Whether a request's `Host`, with or without its port, is one LEDPlayr answers to
    fn knows(&self, host: &str) -> bool {
        let name = normalise(without_port(host));
        let address = name.trim_start_matches('[').trim_end_matches(']');
        address.parse::<IpAddr>().is_ok()
            || name == "localhost"
            || name.ends_with(".local")
            || self.0.contains(&name)
    }
}

fn normalise(name: &str) -> String {
    name.trim().trim_end_matches('.').to_ascii_lowercase()
}

/// `name` from `name:port`, keeping an IPv6 address such as `[::1]` whole
fn without_port(host: &str) -> &str {
    match host.rsplit_once(':') {
        Some((name, port)) if port.bytes().all(|b| b.is_ascii_digit()) && !name.ends_with(':') => {
            name
        }
        _ => host,
    }
}

/// Refuses a request sent to a name LEDPlayr isn't reached by
pub async fn refuse_unknown_hosts(
    State(hosts): State<Arc<KnownHosts>>,
    request: Request,
    next: Next,
) -> Response {
    // Programs that don't send one aren't browsers
    let host = request
        .headers()
        .get(header::HOST)
        .map(|h| h.to_str().unwrap_or_default());
    if let Some(host) = host.filter(|h| !hosts.knows(h)) {
        tracing::warn!("Refused a request for {host}, which isn't a name LEDPlayr knows");
        return APIError::Misdirected(format!(
            "LEDPlayr doesn't answer to {host}. If that's its name, add it to the hosts in \
             the [web] section of its config."
        ))
        .into_response();
    }
    next.run(request).await
}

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
    fn only_names_ledplayr_is_reached_by_are_known() {
        let hosts = KnownHosts::with(["pi".to_string(), "lights.example.com".to_string()]);
        for host in [
            "192.168.1.10:3000",
            "192.168.1.10",
            "[::1]:3000",
            "[fe80::1]",
            "localhost:3000",
            "ledplayr.local",
            "LEDPlayr.Local:3000",
            "pi:3000",
            "lights.example.com",
            "Lights.Example.com.:443",
        ] {
            assert!(hosts.knows(host), "{host}");
        }
        for host in [
            "evil.example",
            "evil.example:3000",
            "pi.evil.example",
            "localhost.evil.example",
            "local",
            "",
        ] {
            assert!(!hosts.knows(host), "{host}");
        }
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
