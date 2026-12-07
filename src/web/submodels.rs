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
    models::{Status, Submodel},
    state::State,
    storage::{self, StorageType},
    web::error::APIError,
};

const SUBMODELS_FILE: &str = "submodels.json";

/// Read the whole submodels collection, defaulting to an empty list if the
/// file doesn't exist yet (no submodels created so far).
fn read_submodels(cfg: &Config) -> Result<Vec<Submodel>> {
    match storage::read_file(cfg, &SUBMODELS_FILE.to_string(), StorageType::Other)? {
        Some(data) => Ok(serde_json::from_slice(&data)?),
        None => Ok(Vec::new()),
    }
}

/// Write the whole submodels collection back out.
fn write_submodels(cfg: &Config, submodels: &[Submodel]) -> Result<()> {
    let bytes = serde_json::to_vec(submodels)?;
    storage::upload_file(cfg, &SUBMODELS_FILE.to_string(), StorageType::Other, bytes)
}

/// List all submodels
///
/// List every saved submodel, across every model. Callers filter by
/// `model` client-side, the same flat-collection pattern `ModelGroup` uses.
#[utoipa::path(
    get,
    path = "/api/submodels",
    responses(
        (status = 200, description = "The list of submodels", body = Vec<Submodel>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Submodels"
)]
pub async fn list_submodels(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let state = state.lock();

    match read_submodels(&state.cfg) {
        Ok(submodels) => Json(submodels).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Get a submodel
///
/// Fetch a single submodel by its parent model name and submodel name
#[utoipa::path(
    get,
    path = "/api/submodel/{model}/{name}",
    params(
        ("model" = String, Path, description = "The parent model's name"),
        ("name" = String, Path, description = "The submodel's name")
    ),
    responses(
        (status = 200, description = "The requested submodel", body = Submodel),
        (status = 404, description = "The submodel wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Submodels"
)]
pub async fn get_submodel(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path((model, name)): extract::Path<(String, String)>,
) -> Response {
    let state = state.lock();

    match read_submodels(&state.cfg) {
        Ok(submodels) => match submodels
            .into_iter()
            .find(|s| s.model == model && s.name == name)
        {
            Some(s) => Json(s).into_response(),
            None => APIError::NotFound("Submodel".into()).into_response(),
        },
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Save a submodel
///
/// Create or overwrite a submodel. `nodes` is preserved exactly as given -
/// it need not be contiguous, need not cover every node in the model, and
/// may overlap another submodel of the same model.
#[utoipa::path(
    put,
    path = "/api/submodel/{model}/{name}",
    params(
        ("model" = String, Path, description = "The parent model's name"),
        ("name" = String, Path, description = "The submodel's name")
    ),
    request_body = Submodel,
    responses(
        (status = 200, description = "The submodel was saved", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Submodels"
)]
pub async fn save_submodel(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path((model, name)): extract::Path<(String, String)>,
    Json(mut submodel): Json<Submodel>,
) -> Response {
    submodel.model = model;
    submodel.name = name;

    let state = state.lock();

    let mut submodels = match read_submodels(&state.cfg) {
        Ok(s) => s,
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };

    match submodels
        .iter_mut()
        .find(|s| s.model == submodel.model && s.name == submodel.name)
    {
        Some(existing) => *existing = submodel,
        None => submodels.push(submodel),
    }

    match write_submodels(&state.cfg, &submodels) {
        Ok(_) => APIError::Ok.into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Delete a submodel
///
/// Remove a saved submodel
#[utoipa::path(
    delete,
    path = "/api/submodel/{model}/{name}",
    params(
        ("model" = String, Path, description = "The parent model's name"),
        ("name" = String, Path, description = "The submodel's name")
    ),
    responses(
        (status = 200, description = "The submodel was removed", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Submodels"
)]
pub async fn del_submodel(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path((model, name)): extract::Path<(String, String)>,
) -> Response {
    let state = state.lock();

    let mut submodels = match read_submodels(&state.cfg) {
        Ok(s) => s,
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };
    submodels.retain(|s| !(s.model == model && s.name == name));

    match write_submodels(&state.cfg, &submodels) {
        Ok(_) => APIError::Ok.into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}
