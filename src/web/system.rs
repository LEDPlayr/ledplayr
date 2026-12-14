use axum::{
    response::{IntoResponse, Response},
    Json,
};
use systemstat::{saturating_sub_bytes, Platform};

use crate::{built_info, models::System};

/// Get information about the device LEDPlayr is running on
#[utoipa::path(
    get,
    path = "/api/system",
    responses(
        (status = 200, description = "System information", body = System)
    ),
    tag = "System"
)]
pub async fn get_system() -> Response {
    let uname = rustix::system::uname();
    let os = ini::Ini::load_from_file("/etc/os-release")
        .ok()
        .and_then(|i| i.get_from(None::<String>, "PRETTY_NAME").map(String::from));

    let sys = systemstat::System::new();
    let memory = sys.memory().ok().map(|m| {
        saturating_sub_bytes(m.total, m.free).as_u64() as f32 / m.total.as_u64().max(1) as f32
    });

    Json(System {
        hostname: uname.nodename().to_string_lossy().into(),
        version: built_info::GIT_VERSION
            .unwrap_or(built_info::PKG_VERSION)
            .into(),
        built: chrono::DateTime::parse_from_rfc2822(built_info::BUILT_TIME_UTC)
            .ok()
            .map(|t| t.to_rfc3339()),
        os,
        kernel: uname.release().to_string_lossy().into(),
        load: sys.load_average().ok().map(|l| l.one),
        memory,
    })
    .into_response()
}
