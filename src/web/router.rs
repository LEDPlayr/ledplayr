use std::{io::ErrorKind, sync::Arc};

use anyhow::anyhow;
use axum::{
    extract::DefaultBodyLimit,
    routing::{get, post, put, MethodRouter},
    Router,
};
use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;
use tower_http::trace::{self, TraceLayer};
use tracing::Level;
use utoipa::OpenApi;
use utoipa_rapidoc::RapiDoc;
use utoipauto::utoipauto;

use crate::web::{
    buttons, config, files, layout, logs, media, meshes, pictures, player, playlists, projects,
    same_site, scenes, schedules, sequences, sync, system, testing, upload, Shared,
};

/// Large enough for a long, high-resolution show
const MAX_UPLOAD: usize = 1 << 30;
const MAX_DOCUMENT: usize = 50_000_000;
/// A picture's frames are at most 1024 pixels square, so this is plenty, and it's read
/// into memory to check it
const MAX_PICTURE: usize = 64 << 20;

#[utoipauto]
#[derive(OpenApi)]
#[openapi()]
pub struct ApiDoc;

/// Every API route, with the methods it takes
fn api_routes() -> Vec<(&'static str, MethodRouter<Shared>)> {
    vec![
        (
            "/api/upload",
            post(upload::file_upload).layer(DefaultBodyLimit::max(MAX_UPLOAD)),
        ),
        (
            "/api/layout",
            get(layout::get_layout).put(layout::save_layout),
        ),
        ("/api/sequences", get(sequences::list_sequences)),
        (
            "/api/sequence/{filename}",
            get(sequences::get_sequence)
                .put(sequences::update_sequence)
                .delete(sequences::del_sequence),
        ),
        (
            "/api/sequence/{filename}/sync",
            get(sequences::get_sequence_sync),
        ),
        (
            "/api/sequence/{filename}/meta",
            get(sequences::get_sequence_meta),
        ),
        (
            "/api/sequence/{filename}/frames",
            get(sequences::get_sequence_frames),
        ),
        (
            "/api/sequence/{filename}/bake",
            // Streamed to a file, and limited as it arrives
            post(sequences::bake_sequence),
        ),
        ("/api/playlists", get(playlists::list_playlists)),
        (
            "/api/playlists/numbered",
            get(playlists::list_playlists_numbered),
        ),
        ("/api/playlist", post(playlists::new_playlist)),
        (
            "/api/playlist/{playlist}",
            get(playlists::get_playlist)
                .put(playlists::update_playlist)
                .delete(playlists::del_playlist),
        ),
        (
            "/api/playlist/{playlist}/detach",
            post(playlists::detach_playlist),
        ),
        ("/api/schedules", get(schedules::list_schedules)),
        ("/api/schedule", post(schedules::new_schedule)),
        (
            "/api/schedule/{schedule}",
            get(schedules::get_schedule)
                .put(schedules::update_schedule)
                .delete(schedules::del_schedule),
        ),
        ("/api/system", get(system::get_system)),
        ("/api/sync/manifest", get(sync::get_manifest)),
        ("/api/sync/compare", get(sync::compare)),
        ("/api/sync/copy", post(sync::copy)),
        ("/api/player", get(player::get_status)),
        ("/api/player/now", get(player::get_now_playing)),
        ("/api/player/attention", get(player::get_attention)),
        ("/api/player/schedule", post(player::start_scheduler)),
        ("/api/player/stop", post(player::stop)),
        ("/api/player/test", post(player::run_test)),
        (
            "/api/player/sequence/{sequence}",
            post(player::run_sequence),
        ),
        (
            "/api/player/playlist/{playlist}",
            post(player::run_playlist),
        ),
        ("/api/pattern", post(testing::get_test_pattern)),
        ("/api/logs", get(logs::list_logs)),
        ("/api/log/{name}", get(logs::get_log)),
        (
            "/api/media/{filename}",
            get(media::get_media).delete(media::del_media),
        ),
        ("/api/media", get(media::list_media)),
        ("/api/media/{filename}/rename", post(media::rename_media)),
        ("/api/pictures", get(pictures::list_pictures)),
        ("/api/pictures/used", get(pictures::pictures_used)),
        (
            "/api/picture/{name}",
            get(pictures::get_picture)
                .put(pictures::save_picture)
                .delete(pictures::del_picture)
                .layer(DefaultBodyLimit::max(MAX_PICTURE)),
        ),
        (
            "/api/picture/{name}/files",
            get(pictures::list_picture_files),
        ),
        (
            "/api/picture/{name}/{file}",
            get(pictures::get_picture_file),
        ),
        ("/api/meshes", get(meshes::list_meshes)),
        ("/api/mesh", post(meshes::new_mesh)),
        (
            "/api/mesh/{mesh}",
            get(meshes::download_mesh)
                .put(meshes::update_mesh)
                .delete(meshes::del_mesh),
        ),
        ("/api/projects", get(projects::list_projects)),
        (
            "/api/project/{name}",
            get(projects::get_project)
                .put(projects::save_project)
                .delete(projects::del_project),
        ),
        (
            "/api/project/{name}/playlist",
            put(projects::set_project_playlist),
        ),
        ("/api/scenes", get(scenes::list_scenes)),
        ("/api/scene", post(scenes::new_scene)),
        (
            "/api/scene/{scene}",
            get(scenes::get_scene)
                .put(scenes::update_scene)
                .delete(scenes::del_scene),
        ),
        ("/api/buttons", get(buttons::list_buttons)),
        ("/api/buttons/receivers", get(buttons::list_receivers)),
        ("/api/buttons/message", post(buttons::button_message)),
        ("/api/button", post(buttons::new_button)),
        ("/api/button/{button}/key", post(buttons::new_button_key)),
        ("/api/button/{button}/press", post(buttons::try_press)),
        (
            "/api/button/{button}",
            get(buttons::get_button)
                .put(buttons::update_button)
                .delete(buttons::del_button),
        ),
        ("/api/config/timezones", get(config::list_timezones)),
        (
            "/api/config/time",
            get(config::get_time).put(config::set_time),
        ),
        (
            "/api/config/bluetooth/devices",
            get(config::list_bluetooth_devices),
        ),
        (
            "/api/config/bluetooth/connect",
            post(config::connect_bluetooth_device),
        ),
        (
            "/api/config/bluetooth/disconnect",
            post(config::disconnect_bluetooth_device),
        ),
        ("/api/config/audio/devices", get(config::list_audio_devices)),
        ("/api/config/audio/device", put(config::set_audio_device)),
        (
            "/api/config/audio/volume",
            get(config::get_volume).put(config::set_volume),
        ),
    ]
}

/// Starts listening on the web app's address, before anything else starts, so a port
/// that's in use stops LEDPlayr with an error rather than leaving it with no web app
pub async fn listen(cfg: &crate::config::Config) -> anyhow::Result<TcpListener> {
    let address = cfg.web_address();
    let listener = TcpListener::bind(address).await.map_err(|e| match e.kind() {
        ErrorKind::AddrInUse => anyhow!(
            "Port {} is already in use. Is LEDPlayr already running? Another port can be set with `port` in the config's [web] section.",
            address.port()
        ),
        _ => anyhow!(e).context(format!("Couldn't listen on {address}")),
    })?;
    tracing::info!("Listening on {address}");
    Ok(listener)
}

pub async fn run_server(state: Shared, cancel: CancellationToken, listener: TcpListener) {
    let app = api_routes()
        .into_iter()
        .fold(Router::new(), |router, (path, methods)| {
            router.route(path, methods)
        })
        .merge(RapiDoc::with_openapi("/api-docs/openapi2.json", ApiDoc::openapi()).path("/rapidoc"))
        .fallback(files::static_handler)
        .layer(DefaultBodyLimit::max(MAX_DOCUMENT))
        .layer(axum::middleware::from_fn(same_site::refuse_other_sites))
        .layer(axum::middleware::from_fn_with_state(
            Arc::new(same_site::KnownHosts::new(&state.cfg)),
            same_site::refuse_unknown_hosts,
        ))
        .layer(
            TraceLayer::new_for_http()
                .make_span_with(trace::DefaultMakeSpan::new().level(Level::DEBUG))
                .on_response(trace::DefaultOnResponse::new().level(Level::DEBUG)),
        )
        .with_state(state.clone());

    match axum::serve(listener, app)
        .with_graceful_shutdown({
            let cancel = cancel.clone();
            async move { cancel.cancelled().await }
        })
        .await
    {
        Ok(_) => {}
        Err(e) => {
            tracing::error!("The web app stopped: {e}");
            // Without it, LEDPlayr can't be used, so stop
            cancel.cancel();
        }
    }
}

#[cfg(test)]
mod tests {
    use std::{collections::BTreeSet, sync::Arc};

    use axum::{body::Body, extract::Request, http::StatusCode, middleware::Next};
    use diesel::{Connection, SqliteConnection};

    use tower::ServiceExt;

    use super::*;
    use crate::state::State;

    const METHODS: [&str; 5] = ["GET", "POST", "PUT", "DELETE", "PATCH"];

    fn state() -> Shared {
        Arc::new(State::new(
            toml::from_str("database_url = ':memory:'\nstorage = '/nowhere'").unwrap(),
            SqliteConnection::establish(":memory:").unwrap(),
            tokio::sync::mpsc::channel(1).0,
        ))
    }

    /// Answers for a route's handler, without running it
    async fn matched(_: Request, _: Next) -> StatusCode {
        StatusCode::IM_A_TEAPOT
    }

    /// Each method and path, with a value in place of each parameter
    fn filled(path: &str) -> String {
        path.split('/')
            .map(|part| if part.starts_with('{') { "x" } else { part })
            .collect::<Vec<_>>()
            .join("/")
    }

    #[tokio::test]
    async fn the_routes_are_the_documented_ones() {
        let routes = api_routes();
        let paths: Vec<&str> = routes.iter().map(|(path, _)| *path).collect();
        let router = routes
            .into_iter()
            .fold(Router::new(), |router, (path, methods)| {
                router.route(
                    path,
                    methods.route_layer(axum::middleware::from_fn(matched)),
                )
            })
            .with_state(state());

        let mut routed = BTreeSet::new();
        for path in paths {
            for method in METHODS {
                let request = Request::builder()
                    .method(method)
                    .uri(filled(path))
                    .body(Body::empty())
                    .unwrap();
                let response = router.clone().oneshot(request).await.unwrap();
                if response.status() == StatusCode::IM_A_TEAPOT {
                    routed.insert(format!("{method} {path}"));
                }
            }
        }

        let documented: BTreeSet<String> = ApiDoc::openapi()
            .paths
            .paths
            .iter()
            .flat_map(|(path, item)| {
                let methods = [
                    ("GET", item.get.is_some()),
                    ("POST", item.post.is_some()),
                    ("PUT", item.put.is_some()),
                    ("DELETE", item.delete.is_some()),
                    ("PATCH", item.patch.is_some()),
                ];
                methods
                    .into_iter()
                    .filter(|(_, there)| *there)
                    .map(move |(method, _)| format!("{method} {path}"))
            })
            .collect();

        let undocumented: Vec<_> = routed.difference(&documented).collect();
        let unrouted: Vec<_> = documented.difference(&routed).collect();
        assert!(
            undocumented.is_empty(),
            "Routed but not documented: {undocumented:?}"
        );
        assert!(
            unrouted.is_empty(),
            "Documented but not routed: {unrouted:?}"
        );
    }
}
