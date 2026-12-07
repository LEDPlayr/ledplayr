use std::sync::Arc;

use anyhow::Result;
use axum::{
    extract,
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;

use crate::{
    config::Config,
    models::{ModelGroup, Status},
    state::State,
    storage::{self, StorageType},
    web::error::APIError,
};

const GROUPS_FILE: &str = "model_groups.json";

/// Read the whole model-groups collection, defaulting to an empty list if
/// the file doesn't exist yet (no groups created so far).
fn read_groups(cfg: &Config) -> Result<Vec<ModelGroup>> {
    match storage::read_file(cfg, &GROUPS_FILE.to_string(), StorageType::Other)? {
        Some(data) => Ok(serde_json::from_slice(&data)?),
        None => Ok(Vec::new()),
    }
}

/// Write the whole model-groups collection back out, preserving each
/// group's `models` order exactly as given.
fn write_groups(cfg: &Config, groups: &[ModelGroup]) -> Result<()> {
    let bytes = serde_json::to_vec(groups)?;
    storage::upload_file(cfg, &GROUPS_FILE.to_string(), StorageType::Other, bytes)
}

/// List all model groups
///
/// List all saved model groups
#[utoipa::path(
    get,
    path = "/api/model-groups",
    responses(
        (status = 200, description = "The list of model groups", body = Vec<ModelGroup>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "ModelGroups"
)]
pub async fn list_model_groups(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
) -> Response {
    let state = state.lock();

    match read_groups(&state.cfg) {
        Ok(groups) => Json(groups).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Get a model group
///
/// Fetch a single model group by name
#[utoipa::path(
    get,
    path = "/api/model-group/{name}",
    params(
        ("name" = String, Path, description = "The group's name")
    ),
    responses(
        (status = 200, description = "The requested group", body = ModelGroup),
        (status = 404, description = "The group wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "ModelGroups"
)]
pub async fn get_model_group(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(name): extract::Path<String>,
) -> Response {
    let state = state.lock();

    match read_groups(&state.cfg) {
        Ok(groups) => match groups.into_iter().find(|g| g.name == name) {
            Some(g) => Json(g).into_response(),
            None => APIError::NotFound("Model group".into()).into_response(),
        },
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Save a model group
///
/// Create or overwrite a model group. `models` order is preserved exactly -
/// it defines the cascade direction when this group is projected in "group"
/// mode by the sequence editor.
#[utoipa::path(
    put,
    path = "/api/model-group/{name}",
    params(
        ("name" = String, Path, description = "The group's name")
    ),
    request_body = ModelGroup,
    responses(
        (status = 200, description = "The group was saved", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "ModelGroups"
)]
pub async fn save_model_group(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(name): extract::Path<String>,
    Json(mut group): Json<ModelGroup>,
) -> Response {
    group.name = name;

    let state = state.lock();

    let mut groups = match read_groups(&state.cfg) {
        Ok(g) => g,
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };

    match groups.iter_mut().find(|g| g.name == group.name) {
        Some(existing) => *existing = group,
        None => groups.push(group),
    }

    match write_groups(&state.cfg, &groups) {
        Ok(_) => APIError::Ok.into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Delete a model group
///
/// Remove a saved model group
#[utoipa::path(
    delete,
    path = "/api/model-group/{name}",
    params(
        ("name" = String, Path, description = "The group's name")
    ),
    responses(
        (status = 200, description = "The group was removed", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "ModelGroups"
)]
pub async fn del_model_group(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(name): extract::Path<String>,
) -> Response {
    let state = state.lock();

    let mut groups = match read_groups(&state.cfg) {
        Ok(g) => g,
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };
    groups.retain(|g| g.name != name);

    match write_groups(&state.cfg, &groups) {
        Ok(_) => APIError::Ok.into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}
