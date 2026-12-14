use axum::{extract, Json};

use crate::{
    db::{
        self,
        models::{NewScene, Scene},
    },
    models::Status,
    state::State,
    web::{
        error::{ok, APIError, Found, Reply},
        AppState,
    },
};

/// List scenes
///
/// List all scenes
#[utoipa::path(
    get,
    path = "/api/scenes",
    responses(
        (status = 200, description = "List of available scenes", body = [Scene]),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Scenes"
)]
pub async fn list_scenes(extract::State(state): AppState) -> Reply<Vec<Scene>> {
    Ok(Json(db::get_scenes(&mut state.lock().db_conn)?))
}

/// Get a scene
///
/// Read a single scene
#[utoipa::path(
    get,
    path = "/api/scene/{scene}",
    params(
        ("scene" = String, Path, description = "The name of the scene")
    ),
    responses(
        (status = 200, description = "The requested scene", body = Scene),
        (status = 404, description = "The scene wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Scenes"
)]
pub async fn get_scene(
    extract::State(state): AppState,
    extract::Path(scene): extract::Path<String>,
) -> Reply<Scene> {
    Ok(Json(
        db::get_scene(&mut state.lock().db_conn, &scene)?.found("Scene")?,
    ))
}

/// New scene
///
/// Create a new scene. A name that's taken is refused, where PUT replaces it.
#[utoipa::path(
    post,
    path = "/api/scene",
    request_body(content = NewScene),
    responses(
        (status = 201, description = "The scene was created", body = Status),
        (status = 422, description = "Incomplete scene supplied", body = Status),
        (status = 409, description = "There's already a scene with that name", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Scenes"
)]
pub async fn new_scene(
    extract::State(state): AppState,
    Json(scene): Json<NewScene>,
) -> Reply<Status> {
    save_scene(&mut state.lock(), scene, true)
}

/// Update a scene
///
/// Create or update the given scene
#[utoipa::path(
    put,
    path = "/api/scene/{scene}",
    params(
        ("scene" = String, Path, description = "The name of the scene")
    ),
    request_body(content = NewScene),
    responses(
        (status = 200, description = "The requested scene was updated", body = Status),
        (status = 422, description = "Incomplete scene supplied", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Scenes"
)]
pub async fn update_scene(
    extract::State(state): AppState,
    extract::Path(scene_name): extract::Path<String>,
    Json(mut scene): Json<NewScene>,
) -> Reply<Status> {
    scene.name = scene_name;
    save_scene(&mut state.lock(), scene, false)
}

/// Delete a scene
///
/// Delete the given scene
#[utoipa::path(
    delete,
    path = "/api/scene/{scene}",
    params(
        ("scene" = String, Path, description = "The name of the scene")
    ),
    responses(
        (status = 200, description = "The requested scene was deleted", body = Status),
        (status = 404, description = "The scene wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Scenes"
)]
pub async fn del_scene(
    extract::State(state): AppState,
    extract::Path(scene): extract::Path<String>,
) -> Reply<Status> {
    db::del_scene(&mut state.lock().db_conn, &scene)?.found("Scene")?;
    ok()
}

/// Saves the scene, refusing a name that's taken if `only_new`
fn save_scene(state: &mut State, scene: NewScene, only_new: bool) -> Reply<Status> {
    if scene.name.is_empty() {
        return Err(APIError::BadRequest("Name cannot be empty".into()));
    }
    if only_new && db::get_scene(&mut state.db_conn, &scene.name)?.is_some() {
        return Err(APIError::Conflict(format!(
            "There's already a scene called {}",
            scene.name
        )));
    }
    db::new_scene(&mut state.db_conn, scene)?;
    ok()
}
