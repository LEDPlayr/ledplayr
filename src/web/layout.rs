use axum::{extract, Json};
use ledplayr_layout::Layout;

use crate::{
    models::Status,
    storage,
    web::{
        error::{APIError, Reply},
        AppState,
    },
};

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
pub async fn get_layout(extract::State(state): AppState) -> Reply<Layout> {
    Ok(Json(storage::read_layout(&state.cfg)?.unwrap_or_default()))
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
    extract::State(state): AppState,
    Json(mut layout): Json<Layout>,
) -> Reply<Layout> {
    // Only one save at a time, so two can't both pass the revision check
    let _saving = state.layout.lock();
    let current = storage::read_layout(&state.cfg)?.unwrap_or_default();
    if layout.revision != current.revision {
        return Err(APIError::Conflict(
            "The layout was changed somewhere else. Reload it and try again.".into(),
        ));
    }
    if let Err(e) = layout.validate() {
        return Err(APIError::BadRequest(e.to_string()));
    }

    layout.revision += 1;
    storage::write_layout(&state.cfg, &layout)?;
    Ok(Json(layout))
}
