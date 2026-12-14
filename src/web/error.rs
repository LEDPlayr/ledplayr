use axum::{http::StatusCode, response::IntoResponse, Json};

use crate::{
    db::{MissingSequences, NameTaken},
    models::Status,
    storage::InvalidFilename,
};

/// What a handler answers with: JSON, or an error
pub type Reply<T> = Result<Json<T>, APIError>;

/// The answer for something that worked and has nothing to say
pub fn ok() -> Reply<Status> {
    Ok(Json(Status {
        status: "ok".into(),
        error: None,
    }))
}

/// Something that may not be there, which is a 404 if it isn't
pub trait Found<T> {
    /// `what` reads before "not found", such as "Scene"
    fn found(self, what: &str) -> Result<T, APIError>;
}

impl<T> Found<T> for Option<T> {
    fn found(self, what: &str) -> Result<T, APIError> {
        self.ok_or_else(|| APIError::NotFound(what.into()))
    }
}

#[derive(Debug)]
pub enum APIError {
    NotFound(String),
    BadRequest(String),
    Forbidden(String),
    Conflict(String),
    /// Another server, such as one being synced with, couldn't be reached or failed
    BadGateway(String),
    /// More was sent than the server takes
    TooLarge(String),
    /// Sent to a name this server doesn't answer to
    Misdirected(String),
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

impl From<diesel::result::Error> for APIError {
    fn from(e: diesel::result::Error) -> Self {
        Self::UnexpectedError(e.into())
    }
}

impl From<serde_json::Error> for APIError {
    fn from(e: serde_json::Error) -> Self {
        Self::UnexpectedError(e.into())
    }
}

/// A blocking task that panicked or was cancelled
impl From<tokio::task::JoinError> for APIError {
    fn from(e: tokio::task::JoinError) -> Self {
        Self::UnexpectedError(e.into())
    }
}

impl From<std::io::Error> for APIError {
    fn from(e: std::io::Error) -> Self {
        Self::UnexpectedError(e.into())
    }
}

impl APIError {
    pub fn status(&self) -> StatusCode {
        match self {
            APIError::NotFound(_) => StatusCode::NOT_FOUND,
            APIError::BadRequest(_) => StatusCode::BAD_REQUEST,
            APIError::Forbidden(_) => StatusCode::FORBIDDEN,
            APIError::Conflict(_) => StatusCode::CONFLICT,
            APIError::BadGateway(_) => StatusCode::BAD_GATEWAY,
            APIError::TooLarge(_) => StatusCode::PAYLOAD_TOO_LARGE,
            APIError::Misdirected(_) => StatusCode::MISDIRECTED_REQUEST,
            APIError::UnexpectedError(e)
                if e.is::<InvalidFilename>() || e.is::<MissingSequences>() =>
            {
                StatusCode::BAD_REQUEST
            }
            APIError::UnexpectedError(e) if e.is::<NameTaken>() => StatusCode::CONFLICT,
            APIError::UnexpectedError(_) => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }
}

impl IntoResponse for APIError {
    fn into_response(self) -> axum::response::Response {
        let status = self.status();
        let error = match self {
            APIError::NotFound(s) => format!("{s} not found"),
            APIError::BadRequest(e)
            | APIError::Forbidden(e)
            | APIError::Conflict(e)
            | APIError::BadGateway(e)
            | APIError::TooLarge(e)
            | APIError::Misdirected(e) => e,
            APIError::UnexpectedError(e) => {
                if status == StatusCode::INTERNAL_SERVER_ERROR {
                    tracing::error!("An unexpected error occured: {e}");
                }
                e.to_string()
            }
        };
        let body = Status {
            status: "error".into(),
            error: Some(error),
        };
        (status, Json(body)).into_response()
    }
}
