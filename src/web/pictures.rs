use std::collections::HashMap;

use axum::{
    extract::{self, Multipart},
    response::Response,
    Json,
};

use crate::{
    models::*,
    pictures::{self, BadPicture},
    web::{
        error::{ok, APIError, Found, Reply},
        stored_file::{self, Disposition},
        AppState,
    },
};

/// List pictures
///
/// Every picture, GIF and video, as the frames it was converted to
#[utoipa::path(
    get,
    path = "/api/pictures",
    responses(
        (status = 200, description = "The pictures", body = Vec<Picture>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Pictures"
)]
pub async fn list_pictures(extract::State(state): AppState) -> Reply<Vec<Picture>> {
    Ok(Json(pictures::list(&state.cfg)?))
}

/// Where pictures are used
///
/// The projects that show each picture, in a Picture or Face clip. Pictures no project
/// shows are left out.
#[utoipa::path(
    get,
    path = "/api/pictures/used",
    responses(
        (status = 200, description = "Each picture's projects", body = HashMap<String, Vec<String>>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Pictures"
)]
pub async fn pictures_used(extract::State(state): AppState) -> Reply<HashMap<String, Vec<String>>> {
    let projects = super::projects::read_projects(&state.cfg)?;
    let mut used: HashMap<String, Vec<String>> = HashMap::new();
    for (project, value) in projects {
        for picture in project_pictures(&value) {
            used.entry(picture).or_default().push(project.clone());
        }
    }
    Ok(Json(used))
}

/// The pictures a project shows, each once
fn project_pictures(project: &serde_json::Value) -> Vec<String> {
    let clips = project
        .get("layers")
        .and_then(|l| l.as_array())
        .into_iter()
        .flatten()
        .filter_map(|layer| layer.get("clips")?.as_array())
        .flatten();
    let mut pictures: Vec<String> = clips
        .filter_map(|clip| clip.pointer("/effect/params/picture")?.as_str())
        .filter(|name| !name.is_empty())
        .map(String::from)
        .collect();
    pictures.sort();
    pictures.dedup();
    pictures
}

/// Get a picture
///
/// What a picture's frames are
#[utoipa::path(
    get,
    path = "/api/picture/{name}",
    params(("name" = String, Path, description = "The picture")),
    responses(
        (status = 200, description = "The picture", body = Picture),
        (status = 404, description = "There's no picture of that name", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Pictures"
)]
pub async fn get_picture(
    extract::State(state): AppState,
    extract::Path(name): extract::Path<String>,
) -> Reply<Picture> {
    let picture = pictures::read(&state.cfg, &name).map_err(error)?;
    Ok(Json(picture.found(&format!("Picture '{name}'"))?))
}

/// Save a picture
///
/// Replaces any picture of the same name. The browser converts the picture to frames,
/// and sends those, a description of them, and the original.
#[utoipa::path(
    put,
    path = "/api/picture/{name}",
    params(("name" = String, Path, description = "The picture")),
    request_body(content_type = "multipart/form-data", content = PictureUpload),
    responses(
        (status = 200, description = "The picture was saved", body = Picture),
        (status = 400, description = "It isn't a whole picture", body = Status),
        (status = 413, description = "It is over 64 MB", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Pictures"
)]
pub async fn save_picture(
    extract::State(state): AppState,
    extract::Path(name): extract::Path<String>,
    mut multipart: Multipart,
) -> Reply<Picture> {
    let mut files = HashMap::new();
    while let Some(field) = multipart.next_field().await? {
        let Some(file) = field.file_name().or(field.name()).map(String::from) else {
            continue;
        };
        files.insert(file, field.bytes().await?.to_vec());
    }

    let state = state.clone();
    let picture = tokio::task::spawn_blocking(move || pictures::save(&state.cfg, &name, files))
        .await?
        .map_err(error)?;
    tracing::info!("Saved picture: {}", picture.name);
    Ok(Json(picture))
}

/// Delete a picture
#[utoipa::path(
    delete,
    path = "/api/picture/{name}",
    params(("name" = String, Path, description = "The picture")),
    responses(
        (status = 200, description = "The picture was deleted", body = Status),
        (status = 404, description = "There's no picture of that name", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Pictures"
)]
pub async fn del_picture(
    extract::State(state): AppState,
    extract::Path(name): extract::Path<String>,
) -> Reply<Status> {
    let deleted = pictures::delete(&state.cfg, &name).map_err(error)?;
    deleted.then_some(()).found(&format!("Picture '{name}'"))?;
    ok()
}

/// List a picture's files
///
/// `picture.json`, the sheets of frames, and the original, as they can be asked for
/// one at a time
#[utoipa::path(
    get,
    path = "/api/picture/{name}/files",
    params(("name" = String, Path, description = "The picture")),
    responses(
        (status = 200, description = "The picture's files", body = Vec<String>),
        (status = 404, description = "There's no picture of that name", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Pictures"
)]
pub async fn list_picture_files(
    extract::State(state): AppState,
    extract::Path(name): extract::Path<String>,
) -> Reply<Vec<String>> {
    let files = pictures::files(&state.cfg, &name).map_err(error)?;
    Ok(Json(files.found(&format!("Picture '{name}'"))?))
}

/// Get one of a picture's files
///
/// `picture.json`, a sheet of frames such as `frames-0.png`, or the original
#[utoipa::path(
    get,
    path = "/api/picture/{name}/{file}",
    params(
        ("name" = String, Path, description = "The picture"),
        ("file" = String, Path, description = "The file")
    ),
    responses(
        (status = 200, description = "The file", body = inline(BinaryFile), content_type = "application/octet-stream"),
        (status = 404, description = "The file wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Pictures"
)]
pub async fn get_picture_file(
    extract::State(state): AppState,
    extract::Path((name, file)): extract::Path<(String, String)>,
    request: extract::Request,
) -> Result<Response, APIError> {
    let (path, file) = {
        let cfg = &state.cfg;
        // The original keeps its own extension, so it can be asked for as just "original"
        let file = if file == "original" {
            pictures::original(cfg, &name)
                .map_err(error)?
                .found(&format!("Picture '{name}'"))?
        } else {
            file
        };
        (pictures::file_path(cfg, &name, &file).map_err(error)?, file)
    };
    // The original is only ever downloaded, and can be any kind of file
    let (mime, disposition) = if pictures::is_original(&file) {
        (
            mime_guess::mime::APPLICATION_OCTET_STREAM,
            Disposition::Download,
        )
    } else {
        (
            mime_guess::from_path(&file).first_or_octet_stream(),
            Disposition::Inline,
        )
    };
    Ok(stored_file::send(&path, &mime, disposition, request, "Picture").await)
}

/// A bad name or picture is the request's fault
fn error(e: anyhow::Error) -> APIError {
    match e.downcast_ref::<BadPicture>() {
        Some(bad) => APIError::BadRequest(bad.to_string()),
        None => e.into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn finds_the_pictures_a_project_shows() {
        let project = json!({"layers": [
            {"clips": [
                {"effect": {"effect": "picture", "params": {"picture": "star"}}},
                {"effect": {"effect": "solid", "params": {}}},
            ]},
            {"clips": [
                {"effect": {"effect": "face", "params": {"picture": "santa"}}},
                {"effect": {"effect": "picture", "params": {"picture": "star"}}},
                {"effect": {"kind": "imported", "sequence": "x.fseq"}},
            ]},
        ]});
        assert_eq!(project_pictures(&project), ["santa", "star"]);
        assert!(project_pictures(&json!({})).is_empty());
    }
}
