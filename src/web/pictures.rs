use std::{collections::HashMap, sync::Arc};

use axum::{
    extract::{self, Multipart},
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;

use crate::{
    models::*,
    pictures::{self, BadPicture},
    state::State,
    web::{
        error::APIError,
        stored_file::{self, Disposition},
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
pub async fn list_pictures(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    match pictures::list(&state.lock().cfg) {
        Ok(list) => Json(list).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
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
pub async fn pictures_used(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let projects = super::projects::read_projects(&state.lock().cfg);
    match projects {
        Ok(projects) => {
            let mut used: HashMap<String, Vec<String>> = HashMap::new();
            for (project, value) in projects {
                for picture in project_pictures(&value) {
                    used.entry(picture).or_default().push(project.clone());
                }
            }
            Json(used).into_response()
        }
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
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
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(name): extract::Path<String>,
) -> Response {
    match pictures::read(&state.lock().cfg, &name) {
        Ok(Some(picture)) => Json(picture).into_response(),
        Ok(None) => APIError::NotFound(format!("Picture '{name}'")).into_response(),
        Err(e) => error(e).into_response(),
    }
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
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(name): extract::Path<String>,
    mut multipart: Multipart,
) -> Response {
    let mut files = HashMap::new();
    loop {
        let field = match multipart.next_field().await {
            Ok(Some(field)) => field,
            Ok(None) => break,
            Err(e) => return APIError::from(e).into_response(),
        };
        let Some(file) = field.file_name().or(field.name()).map(String::from) else {
            continue;
        };
        match field.bytes().await {
            Ok(data) => files.insert(file, data.to_vec()),
            Err(e) => return APIError::from(e).into_response(),
        };
    }

    let state = state.clone();
    match tokio::task::spawn_blocking(move || pictures::save(&state.lock().cfg, &name, files)).await
    {
        Ok(Ok(picture)) => {
            tracing::info!("Saved picture: {}", picture.name);
            Json(picture).into_response()
        }
        Ok(Err(e)) => error(e).into_response(),
        Err(e) => APIError::UnexpectedError(e.into()).into_response(),
    }
}

/// Delete a picture
#[utoipa::path(
    delete,
    path = "/api/picture/{name}",
    params(("name" = String, Path, description = "The picture")),
    responses(
        (status = 200, description = "The picture was deleted", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Pictures"
)]
pub async fn del_picture(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(name): extract::Path<String>,
) -> Response {
    match pictures::delete(&state.lock().cfg, &name) {
        Ok(()) => APIError::Ok.into_response(),
        Err(e) => error(e).into_response(),
    }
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
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(name): extract::Path<String>,
) -> Response {
    match pictures::files(&state.lock().cfg, &name) {
        Ok(Some(files)) => Json(files).into_response(),
        Ok(None) => APIError::NotFound(format!("Picture '{name}'")).into_response(),
        Err(e) => error(e).into_response(),
    }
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
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path((name, file)): extract::Path<(String, String)>,
    request: extract::Request,
) -> Response {
    let path = {
        let cfg = &state.lock().cfg;
        // The original keeps its own extension, so it can be asked for as just "original"
        let file = if file == "original" {
            match pictures::original(cfg, &name) {
                Ok(Some(original)) => original,
                Ok(None) => return APIError::NotFound(format!("Picture '{name}'")).into_response(),
                Err(e) => return error(e).into_response(),
            }
        } else {
            file
        };
        pictures::file_path(cfg, &name, &file).map(|path| (path, file))
    };
    match path {
        // The original is only ever downloaded, and can be any kind of file
        Ok((path, file)) if pictures::is_original(&file) => {
            let mime = mime_guess::mime::APPLICATION_OCTET_STREAM;
            stored_file::send(&path, &mime, Disposition::Download, request, "Picture").await
        }
        Ok((path, file)) => {
            let mime = mime_guess::from_path(&file).first_or_octet_stream();
            stored_file::send(&path, &mime, Disposition::Inline, request, "Picture").await
        }
        Err(e) => error(e).into_response(),
    }
}

/// A bad name or picture is the request's fault
fn error(e: anyhow::Error) -> APIError {
    match e.downcast_ref::<BadPicture>() {
        Some(bad) => APIError::BadRequest(bad.to_string()),
        None if e
            .downcast_ref::<crate::storage::InvalidFilename>()
            .is_some() =>
        {
            APIError::BadRequest(e.to_string())
        }
        None => APIError::UnexpectedError(e),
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
