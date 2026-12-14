use axum::{extract, response::Response, Json};

use crate::{
    db::{
        self,
        models::{Mesh, NewMesh},
    },
    models::{BinaryFile, Status},
    state::State,
    storage::{self, StorageType},
    web::{
        error::{ok, APIError, Found, Reply},
        stored_file::{self, Disposition},
        AppState,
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
pub async fn list_meshes(extract::State(state): AppState) -> Reply<Vec<Mesh>> {
    Ok(Json(db::get_meshes(&mut state.lock().db_conn)?))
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
    extract::State(state): AppState,
    extract::Path(mesh_name): extract::Path<String>,
    request: extract::Request,
) -> Result<Response, APIError> {
    let path = storage::file_path(&state.lock().cfg, &mesh_name, StorageType::Meshes)?;
    let mime = "model/gltf-binary".parse().expect("valid MIME type");
    Ok(stored_file::send(&path, &mime, Disposition::Inline, request, "Mesh").await)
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
pub async fn new_mesh(extract::State(state): AppState, Json(mesh): Json<NewMesh>) -> Reply<Status> {
    save_mesh(&mut state.lock(), mesh, true)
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
    extract::State(state): AppState,
    extract::Path(mesh_name): extract::Path<String>,
    Json(mut mesh): Json<NewMesh>,
) -> Reply<Status> {
    mesh.name = mesh_name;
    save_mesh(&mut state.lock(), mesh, false)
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
    extract::State(state): AppState,
    extract::Path(mesh): extract::Path<String>,
) -> Reply<Status> {
    let mut state = state.lock();

    // A mesh can be uploaded without saying where it goes, so it's only missing if
    // neither its row nor its file is there
    let row = db::del_mesh(&mut state.db_conn, &mesh)?.is_some();
    let file = storage::del_file(&state.cfg, &mesh, StorageType::Meshes)?;
    (row || file).then_some(()).found("Mesh")?;
    ok()
}

/// Saves the mesh, refusing a name that's taken if `only_new`
fn save_mesh(state: &mut State, mesh: NewMesh, only_new: bool) -> Reply<Status> {
    if mesh.name.is_empty() {
        return Err(APIError::BadRequest("Name cannot be empty".into()));
    }
    if only_new
        && db::get_meshes(&mut state.db_conn)?
            .iter()
            .any(|m| m.name == mesh.name)
    {
        return Err(APIError::Conflict(format!(
            "There's already a mesh called {}",
            mesh.name
        )));
    }
    db::new_mesh(&mut state.db_conn, mesh)?;
    ok()
}
