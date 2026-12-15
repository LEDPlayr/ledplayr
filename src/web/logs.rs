use axum::{extract, response::Response, Json};
use serde::Serialize;
use utoipa::ToSchema;

use crate::{
    models::Status,
    storage,
    web::{
        error::{APIError, Reply},
        stored_file::{self, Disposition},
        AppState,
    },
};

/// The log files, if the log is written to files
#[derive(Serialize, ToSchema)]
pub struct LogList {
    /// Whether the log is written to files, with a `[log]` section in the config
    enabled: bool,
    /// The files' names, oldest first
    files: Vec<String>,
}

/// Get log filenames
#[utoipa::path(
    get,
    path = "/api/logs",
    responses(
        (status = 200, description = "The log files, if the log is written to files", body = LogList),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Logs"
)]
pub async fn list_logs(extract::State(state): AppState) -> Reply<LogList> {
    // Based on
    // https://docs.rs/tracing-appender/latest/src/tracing_appender/rolling.rs.html#571
    let Some(log) = &state.cfg.log else {
        return Ok(Json(LogList {
            enabled: false,
            files: Vec::new(),
        }));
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
    Ok(Json(LogList {
        enabled: true,
        files,
    }))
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
        (status = 400, description = "The name isn't a file's name", body = Status),
        (status = 404, description = "There's no such log, or the log isn't written to files", body = Status),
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
    let Some(directory) = state.cfg.log.as_ref().map(|l| l.directory.clone()) else {
        return Err(APIError::NotFound(
            "The log isn't written to files. Add a [log] section to the config to turn it on."
                .into(),
        ));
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
