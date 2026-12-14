use std::{net::Ipv4Addr, sync::Arc};

use anyhow::Context;
use axum::{
    extract::DefaultBodyLimit,
    routing::{get, post, put},
    Router,
};
use parking_lot::Mutex;
use tokio_util::sync::CancellationToken;
use tower_http::trace::{self, TraceLayer};
use tracing::Level;
use utoipa::OpenApi;
use utoipa_rapidoc::RapiDoc;
use utoipauto::utoipauto;

use crate::{
    state::State,
    web::{
        buttons, config, files, layout, logs, media, meshes, pictures, player, playlists, projects,
        same_site, scenes, schedules, sequences, sync, system, testing, upload,
    },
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

pub async fn run_server(state: Arc<Mutex<State>>, cancel: CancellationToken) {
    let mut ip = Ipv4Addr::new(0, 0, 0, 0);
    let mut port = 3000;

    if let Some(web) = &state.lock().cfg.web {
        if let Some(bind) = web.bind {
            ip = bind;
        }
        if let Some(p) = web.port {
            port = p;
        }
    }

    let listener = tokio::net::TcpListener::bind(format!("{ip}:{port}"))
        .await
        .context("Web listener failed")
        .unwrap();

    tracing::info!(
        "Listening on {}",
        listener
            .local_addr()
            .context("Failed to get local address")
            .unwrap()
    );

    let app = Router::new()
        .merge(RapiDoc::with_openapi("/api-docs/openapi2.json", ApiDoc::openapi()).path("/rapidoc"))
        .route(
            "/api/upload",
            post(upload::file_upload).layer(DefaultBodyLimit::max(MAX_UPLOAD)),
        )
        .route(
            "/api/layout",
            get(layout::get_layout).put(layout::save_layout),
        )
        .route("/api/sequences", get(sequences::list_sequences))
        .route(
            "/api/sequence/{filename}",
            get(sequences::get_sequence)
                .put(sequences::update_sequence)
                .delete(sequences::del_sequence),
        )
        .route(
            "/api/sequence/{filename}/sync",
            get(sequences::get_sequence_sync),
        )
        .route(
            "/api/sequence/{filename}/meta",
            get(sequences::get_sequence_meta),
        )
        .route(
            "/api/sequence/{filename}/frames",
            get(sequences::get_sequence_frames),
        )
        .route(
            "/api/sequence/{filename}/bake",
            post(sequences::bake_sequence).layer(DefaultBodyLimit::max(MAX_UPLOAD)),
        )
        .route("/api/playlists", get(playlists::list_playlists))
        .route(
            "/api/playlists/numbered",
            get(playlists::list_playlists_numbered),
        )
        .route("/api/playlist", post(playlists::new_playlist))
        .route(
            "/api/playlist/{playlist}",
            get(playlists::get_playlist)
                .put(playlists::update_playlist)
                .delete(playlists::del_playlist),
        )
        .route(
            "/api/playlist/{playlist}/detach",
            post(playlists::detach_playlist),
        )
        .route("/api/schedules", get(schedules::list_schedules))
        .route("/api/schedule", post(schedules::new_schedule))
        .route(
            "/api/schedule/{schedule}",
            get(schedules::get_schedule)
                .put(schedules::update_schedule)
                .delete(schedules::del_schedule),
        )
        .route("/api/system", get(system::get_system))
        .route("/api/sync/manifest", get(sync::get_manifest))
        .route("/api/sync/compare", get(sync::compare))
        .route("/api/sync/copy", post(sync::copy))
        .route("/api/player", get(player::get_status))
        .route("/api/player/now", get(player::get_now_playing))
        .route("/api/player/attention", get(player::get_attention))
        .route("/api/player/schedule", post(player::start_scheduler))
        .route("/api/player/stop", post(player::stop))
        .route("/api/player/test", post(player::run_test))
        .route(
            "/api/player/sequence/{sequence}",
            post(player::run_sequence),
        )
        .route(
            "/api/player/playlist/{playlist}",
            post(player::run_playlist),
        )
        .route("/api/test_pattern", post(testing::get_test_pattern))
        .route("/api/logs", get(logs::list_logs))
        .route("/api/log/{name}", get(logs::get_log))
        .route(
            "/api/media/{filename}",
            get(media::get_media).delete(media::del_media),
        )
        .route("/api/media", get(media::list_media))
        .route("/api/media/details", get(media::list_media_details))
        .route("/api/media/{filename}/rename", post(media::rename_media))
        .route("/api/pictures", get(pictures::list_pictures))
        .route("/api/pictures/used", get(pictures::pictures_used))
        .route(
            "/api/picture/{name}",
            get(pictures::get_picture)
                .put(pictures::save_picture)
                .delete(pictures::del_picture)
                .layer(DefaultBodyLimit::max(MAX_PICTURE)),
        )
        .route(
            "/api/picture/{name}/files",
            get(pictures::list_picture_files),
        )
        .route(
            "/api/picture/{name}/{file}",
            get(pictures::get_picture_file),
        )
        .route("/api/meshes", get(meshes::list_meshes))
        .route("/api/mesh", post(meshes::new_mesh))
        .route(
            "/api/mesh/{mesh}",
            get(meshes::download_mesh)
                .put(meshes::update_mesh)
                .delete(meshes::del_mesh),
        )
        .route("/api/projects", get(projects::list_projects))
        .route(
            "/api/project/{name}",
            get(projects::get_project)
                .put(projects::save_project)
                .delete(projects::del_project),
        )
        .route(
            "/api/project/{name}/playlist",
            put(projects::set_project_playlist),
        )
        .route("/api/scenes", get(scenes::list_scenes))
        .route("/api/scene", post(scenes::new_scene))
        .route(
            "/api/scenes/{scene}",
            get(scenes::get_scene)
                .put(scenes::update_scene)
                .delete(scenes::del_scene),
        )
        .route("/api/buttons", get(buttons::list_buttons))
        .route("/api/buttons/receivers", get(buttons::list_receivers))
        .route("/api/buttons/message", post(buttons::button_message))
        .route("/api/button", post(buttons::new_button))
        .route("/api/button/{button}/key", post(buttons::new_button_key))
        .route("/api/button/{button}/press", post(buttons::try_press))
        .route(
            "/api/button/{button}",
            get(buttons::get_button)
                .put(buttons::update_button)
                .delete(buttons::del_button),
        )
        .route("/api/config/timezones", get(config::list_timezones))
        .route(
            "/api/config/timezone",
            get(config::get_current_time_and_timezone).post(config::set_timezone),
        )
        .route(
            "/api/config/bluetooth/devices",
            get(config::list_bluetooth_devices),
        )
        .route(
            "/api/config/bluetooth/connect",
            post(config::connect_bluetooth_device),
        )
        .route(
            "/api/config/bluetooth/disconnect",
            post(config::disconnect_bluetooth_device),
        )
        .route("/api/config/audio/devices", get(config::list_audio_devices))
        .route(
            "/api/config/audio/default",
            post(config::set_default_audio_device),
        )
        .route(
            "/api/config/audio/volume",
            get(config::get_volume).put(config::set_volume),
        )
        .fallback(files::static_handler)
        .layer(DefaultBodyLimit::max(MAX_DOCUMENT))
        .layer(axum::middleware::from_fn(same_site::refuse_other_sites))
        .layer(
            TraceLayer::new_for_http()
                .make_span_with(trace::DefaultMakeSpan::new().level(Level::DEBUG))
                .on_response(trace::DefaultOnResponse::new().level(Level::DEBUG)),
        )
        .with_state(state.clone());

    match axum::serve(listener, app)
        .with_graceful_shutdown(async move { cancel.cancelled().await })
        .await
    {
        Ok(_) => {}
        Err(e) => tracing::error!("Axum exited with an error: {}", e),
    }
}
