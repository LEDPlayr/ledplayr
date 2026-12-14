use std::sync::Arc;

use anyhow::anyhow;
use axum::{
    extract::{self},
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;

use crate::{
    models::Status,
    state::State,
    storage,
    web::{
        error::APIError,
        stored_file::{self, Disposition},
    },
};

/// Get log filenames
#[utoipa::path(
    get,
    path = "/api/logs",
    responses(
        (status = 200, description = "List of log filenames", body = Vec<String>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Logs"
)]
pub async fn list_logs(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let state = state.lock();

    // Based on
    // https://docs.rs/tracing-appender/latest/src/tracing_appender/rolling.rs.html#571
    let files = match &state.cfg.log {
        Some(log) => std::fs::read_dir(&log.directory)
            .map(|dir| {
                dir.filter_map(|entry| {
                    let entry = entry.ok()?;
                    let metadata = entry.metadata().ok()?;

                    if !metadata.is_file() {
                        return None;
                    }

                    let filename = entry.file_name();
                    let filename = filename.to_str()?;
                    if let Some(prefix) = &log.prefix {
                        if !filename.starts_with(prefix) {
                            return None;
                        }
                    }

                    if let Some(period) = &log.period {
                        if log.prefix.is_none()
                            && time::Date::parse(filename, &period.date_format()).is_err()
                        {
                            return None;
                        }
                    }

                    Some(filename.to_string())
                })
                .collect::<Vec<_>>()
            })
            .map_err(|e| anyhow!(e)),
        None => Err(anyhow!("Logging not enabled")),
    };

    match files {
        Ok(mut files) => {
            files.sort();
            Json(files).into_response()
        }
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Get a specific log
#[utoipa::path(
    get,
    path = "/api/log/{name}",
    params(
        ("name" = String, Path, description = "The name of the log to display")
    ),
    responses(
        (status = 200, description = "The log", body = String, content_type = "text/plain"),
        (status = 400, description = "Logging is disabled", body = Status),
        (status = 404, description = "There's no such log", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Logs"
)]
pub async fn get_log(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(name): extract::Path<String>,
    request: extract::Request,
) -> Response {
    // Logs can be large, so the lock's let go before it's read, and it's sent a piece
    // at a time
    let Some(directory) = state.lock().cfg.log.as_ref().map(|l| l.directory.clone()) else {
        return APIError::BadRequest("File logging is disabled".into()).into_response();
    };
    if let Err(e) = storage::check_filename(&name) {
        return APIError::BadRequest(e.to_string()).into_response();
    }
    let path = std::path::Path::new(&directory).join(&name);
    stored_file::send(
        &path,
        &mime_guess::mime::TEXT_PLAIN_UTF_8,
        Disposition::Inline,
        request,
        "Log",
    )
    .await
}
