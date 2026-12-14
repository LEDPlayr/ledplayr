use std::sync::Arc;

use axum::{
    extract::{self},
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;

use crate::{
    db::{
        self,
        models::{Mesh, NewMesh},
    },
    models::{BinaryFile, Status},
    state::State,
    storage::{self, StorageType},
    web::{
        error::APIError,
        stored_file::{self, Disposition},
    },
};

/// List all meshes
///
/// List all 3D meshes
#[utoipa::path(
    get,
    path = "/api/meshes",
    responses(
        (status = 200, description = "List of meshes", body = Vec<Mesh>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Meshes"
)]
pub async fn list_meshes(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let mut state = state.lock();

    match db::get_meshes(&mut state.db_conn) {
        Ok(m) => Json(m).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Get a 3D mesh
///
/// Download a 3D mesh for the virtual display
#[utoipa::path(
    get,
    path = "/api/mesh/{mesh}",
    params(
        ("mesh" = String, Path, description = "The name of the mesh")
    ),
    responses(
        (status = 200, description = "The requested mesh", body = inline(BinaryFile), content_type = "application/octet-stream"),
        (status = 404, description = "Unknown mesh", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Meshes"
)]
pub async fn download_mesh(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(mesh_name): extract::Path<String>,
    request: extract::Request,
) -> Response {
    let path = storage::file_path(&state.lock().cfg, &mesh_name, StorageType::Meshes);
    match path {
        Ok(path) => {
            let mime = "model/gltf-binary".parse().expect("valid MIME type");
            stored_file::send(&path, &mime, Disposition::Inline, request, "Mesh").await
        }
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// New mesh
///
/// Create a new mesh. A name that's taken is refused, where PUT replaces it.
#[utoipa::path(
    post,
    path = "/api/mesh",
    request_body(content = NewMesh),
    responses(
        (status = 201, description = "The mesh was created", body = Status),
        (status = 422, description = "Incomplete mesh supplied", body = Status),
        (status = 409, description = "There's already a mesh with that name", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Meshes"
)]
pub async fn new_mesh(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    Json(mesh): Json<NewMesh>,
) -> Response {
    save_mesh(state, mesh, true).await
}

/// Update a mesh
///
/// Create or update the given mesh
#[utoipa::path(
    put,
    path = "/api/mesh/{mesh}",
    params(
        ("mesh" = String, Path, description = "The name of the mesh")
    ),
    request_body(content = NewMesh),
    responses(
        (status = 200, description = "The requested mesh was updated", body = Status),
        (status = 422, description = "Incomplete mesh supplied", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Meshes"
)]
pub async fn update_mesh(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(mesh_name): extract::Path<String>,
    Json(mut mesh): Json<NewMesh>,
) -> Response {
    mesh.name = mesh_name;
    save_mesh(state, mesh, false).await
}

/// Delete a mesh
///
/// Delete the given mesh
#[utoipa::path(
    delete,
    path = "/api/mesh/{mesh}",
    params(
        ("mesh" = String, Path, description = "The name of the mesh")
    ),
    responses(
        (status = 200, description = "The requested mesh was deleted, with its file", body = Status),
        (status = 404, description = "The mesh wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Meshes"
)]
pub async fn del_mesh(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(mesh): extract::Path<String>,
) -> Response {
    let mut state = state.lock();

    // A mesh can be uploaded without saying where it goes, so it's only missing if
    // neither its row nor its file is there
    let row = match db::del_mesh(&mut state.db_conn, &mesh) {
        Ok(row) => row.is_some(),
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };
    match storage::del_file(&state.cfg, &mesh, StorageType::Meshes) {
        Ok(file) if row || file => APIError::Ok.into_response(),
        Ok(_) => APIError::NotFound("Mesh".into()).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Saves the mesh, refusing a name that's taken if `only_new`
async fn save_mesh(state: Arc<Mutex<State>>, mesh: NewMesh, only_new: bool) -> Response {
    if mesh.name.is_empty() {
        return APIError::BadRequest("Name cannot be empty".into()).into_response();
    }

    let mut state = state.lock();

    if only_new {
        match db::get_meshes(&mut state.db_conn) {
            Ok(meshes) if meshes.iter().any(|m| m.name == mesh.name) => {
                return APIError::Conflict(format!("There's already a mesh called {}", mesh.name))
                    .into_response();
            }
            Ok(_) => {}
            Err(e) => return APIError::UnexpectedError(e).into_response(),
        }
    }

    match db::new_mesh(&mut state.db_conn, mesh) {
        Ok(_) => APIError::Ok.into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}
