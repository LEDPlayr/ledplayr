use anyhow::anyhow;
use axum::{extract, response::Response, Json};

use crate::{
    models::Status,
    storage,
    web::{
        error::{APIError, Reply},
        stored_file::{self, Disposition},
        AppState,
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
pub async fn list_logs(extract::State(state): AppState) -> Reply<Vec<String>> {
    let state = state.lock();

    // Based on
    // https://docs.rs/tracing-appender/latest/src/tracing_appender/rolling.rs.html#571
    let Some(log) = &state.cfg.log else {
        return Err(anyhow!("Logging not enabled").into());
    };
    let mut files: Vec<String> = std::fs::read_dir(&log.directory)?
        .filter_map(|entry| {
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
        .collect();

    files.sort();
    Ok(Json(files))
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
    extract::State(state): AppState,
    extract::Path(name): extract::Path<String>,
    request: extract::Request,
) -> Result<Response, APIError> {
    // Logs can be large, so the lock's let go before it's read, and it's sent a piece
    // at a time
    let Some(directory) = state.lock().cfg.log.as_ref().map(|l| l.directory.clone()) else {
        return Err(APIError::BadRequest("File logging is disabled".into()));
    };
    storage::check_filename(&name).map_err(|e| APIError::BadRequest(e.to_string()))?;
    let path = std::path::Path::new(&directory).join(&name);
    Ok(stored_file::send(
        &path,
        &mime_guess::mime::TEXT_PLAIN_UTF_8,
        Disposition::Inline,
        request,
        "Log",
    )
    .await)
}
