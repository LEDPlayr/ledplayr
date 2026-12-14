use axum::{http::StatusCode, response::IntoResponse, Json};

use crate::{models::Status, storage::InvalidFilename};

#[derive(Debug)]
pub enum APIError {
    Ok,
    NotFound(String),
    BadRequest(String),
    Forbidden(String),
    Conflict(String),
    /// Another server, such as one being synced with, couldn't be reached or failed
    BadGateway(String),
    /// More was sent than the server takes
    TooLarge(String),
    UnexpectedError(anyhow::Error),
}

/// A form that couldn't be read, which is the request's fault, or too big
impl From<axum::extract::multipart::MultipartError> for APIError {
    fn from(e: axum::extract::multipart::MultipartError) -> Self {
        if e.status() == StatusCode::PAYLOAD_TOO_LARGE {
            Self::TooLarge(e.body_text())
        } else {
            Self::BadRequest(e.body_text())
        }
    }
}

impl From<anyhow::Error> for APIError {
    fn from(e: anyhow::Error) -> Self {
        Self::UnexpectedError(e)
    }
}

impl IntoResponse for APIError {
    fn into_response(self) -> axum::response::Response {
        match self {
            APIError::Ok => Json(Status {
                status: "ok".into(),
                error: None,
            })
            .into_response(),
            APIError::NotFound(s) => (
                StatusCode::NOT_FOUND,
                Json(Status {
                    status: "error".into(),
                    error: Some(format!("{s} not found")),
                }),
            )
                .into_response(),
            APIError::BadRequest(e) => (
                StatusCode::BAD_REQUEST,
                Json(Status {
                    status: "error".into(),
                    error: Some(e),
                }),
            )
                .into_response(),
            APIError::Forbidden(e) => (
                StatusCode::FORBIDDEN,
                Json(Status {
                    status: "error".into(),
                    error: Some(e),
                }),
            )
                .into_response(),
            APIError::Conflict(e) => (
                StatusCode::CONFLICT,
                Json(Status {
                    status: "error".into(),
                    error: Some(e),
                }),
            )
                .into_response(),
            APIError::TooLarge(e) => (
                StatusCode::PAYLOAD_TOO_LARGE,
                Json(Status {
                    status: "error".into(),
                    error: Some(e),
                }),
            )
                .into_response(),
            APIError::BadGateway(e) => (
                StatusCode::BAD_GATEWAY,
                Json(Status {
                    status: "error".into(),
                    error: Some(e),
                }),
            )
                .into_response(),
            APIError::UnexpectedError(e) if e.is::<InvalidFilename>() => {
                APIError::BadRequest(e.to_string()).into_response()
            }
            APIError::UnexpectedError(e) => {
                tracing::error!("An unexpected error occured: {e}");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(Status {
                        status: "error".into(),
                        error: Some(e.to_string()),
                    }),
                )
                    .into_response()
            }
        }
    }
}
