use std::sync::Arc;

use axum::{
    extract,
    response::{IntoResponse, Response},
    Json,
};
use ledplayr_layout::Layout;
use parking_lot::Mutex;

use crate::{models::Status, state::State, storage, web::error::APIError};

/// Get the layout
///
/// Every model, controller and group in the show. A new install has an empty
/// layout.
#[utoipa::path(
    get,
    path = "/api/layout",
    responses(
        (status = 200, description = "The layout", body = Layout),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Layout"
)]
pub async fn get_layout(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let state = state.lock();

    match storage::read_layout(&state.cfg) {
        Ok(layout) => Json(layout.unwrap_or_default()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Save the layout
///
/// Replaces the whole layout. `revision` must match the saved layout, so that
/// two people editing at once can't undo each other's changes. The player uses
/// the new layout the next time it's started.
#[utoipa::path(
    put,
    path = "/api/layout",
    request_body(content = Layout),
    responses(
        (status = 200, description = "The saved layout, with its new revision", body = Layout),
        (status = 400, description = "The layout isn't valid", body = Status),
        (status = 409, description = "The layout has changed since it was read", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Layout"
)]
pub async fn save_layout(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    Json(mut layout): Json<Layout>,
) -> Response {
    let state = state.lock();

    let current = match storage::read_layout(&state.cfg) {
        Ok(layout) => layout.unwrap_or_default(),
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };
    if layout.revision != current.revision {
        return APIError::Conflict(
            "The layout was changed somewhere else. Reload it and try again.".into(),
        )
        .into_response();
    }
    if let Err(e) = layout.validate() {
        return APIError::BadRequest(e.to_string()).into_response();
    }

    layout.revision += 1;
    match storage::write_layout(&state.cfg, &layout) {
        Ok(()) => Json(layout).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}
