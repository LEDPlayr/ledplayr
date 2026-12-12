use std::sync::Arc;

use axum::{
    extract,
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::{
    models::Status,
    state::State,
    sync::{
        self,
        copy::{self, Direction, SyncRef, COPYABLE},
        Comparison, SyncManifest,
    },
    web::error::APIError,
};

/// Everything this LEDPlayr has
///
/// Every file and setting that can be synced, with a hash of each, so that another
/// LEDPlayr can tell what's different. The first call reads every file, so it can be
/// slow.
#[utoipa::path(
    get,
    path = "/api/sync/manifest",
    responses(
        (status = 200, description = "Everything this LEDPlayr has", body = SyncManifest),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sync"
)]
pub async fn get_manifest(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    match tokio::task::spawn_blocking(move || sync::manifest(&state)).await {
        Ok(Ok(manifest)) => Json(manifest).into_response(),
        Ok(Err(e)) => APIError::UnexpectedError(e).into_response(),
        Err(e) => APIError::UnexpectedError(e.into()).into_response(),
    }
}

/// The other LEDPlayr couldn't be reached, and why that might be
fn unreachable(e: anyhow::Error) -> APIError {
    APIError::BadGateway(format!(
        "{e:#}. Check LEDPlayr's running there, and that its web settings don't bind it to \
         127.0.0.1, which only lets that machine in."
    ))
}

#[derive(Deserialize, IntoParams)]
pub struct CompareWith {
    /// The other LEDPlayr's address, like `192.168.1.20` or `ledplayr.local:3000`
    with: String,
}

/// Compare with another LEDPlayr
///
/// Asks the other LEDPlayr what it has, and says what's the same, what's different and
/// what's only on one side. Nothing is changed on either.
#[utoipa::path(
    get,
    path = "/api/sync/compare",
    params(CompareWith),
    responses(
        (status = 200, description = "How the two differ", body = Comparison),
        (status = 400, description = "The address isn't valid", body = Status),
        (status = 409, description = "The two are different versions of LEDPlayr", body = Status),
        (status = 502, description = "The other LEDPlayr couldn't be reached", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sync"
)]
pub async fn compare(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Query(CompareWith { with }): extract::Query<CompareWith>,
) -> Response {
    let url = match sync::normalise_address(&with) {
        Ok(url) => url,
        Err(e) => return APIError::BadRequest(e).into_response(),
    };
    let result = tokio::task::spawn_blocking(move || -> Result<Comparison, APIError> {
        let server =
            ledplayr_client::Server::new(&url).map_err(|e| APIError::BadRequest(e.to_string()))?;
        let address = server.address().to_string();
        let there: SyncManifest = server
            .get("/api/sync/manifest")
            .map_err(unreachable)?
            .expect(&format!("ask {address} what it has"))
            .map_err(|e| APIError::BadGateway(format!("{e:#}")))?;

        let here = sync::manifest(&state)?;
        if here.version != there.version {
            return Err(APIError::Conflict(format!(
                "This LEDPlayr is version {} and the one at {address} is {}. Update them to the \
                 same version, then compare again.",
                here.version, there.version
            )));
        }
        Ok(Comparison {
            address,
            version: here.version,
            items: sync::compare(&here.items, &there.items),
        })
    })
    .await;

    match result {
        Ok(Ok(comparison)) => Json(comparison).into_response(),
        Ok(Err(e)) => e.into_response(),
        Err(e) => APIError::UnexpectedError(e.into()).into_response(),
    }
}

/// What to copy, and which way
#[derive(Deserialize, ToSchema)]
pub struct CopyRequest {
    /// The other LEDPlayr's address, like `192.168.1.20` or `ledplayr.local:3000`
    with: String,
    direction: Direction,
    items: Vec<SyncRef>,
}

/// Something that couldn't be copied, and why
#[derive(Serialize, ToSchema)]
pub struct CopyFailure {
    #[serde(flatten)]
    item: SyncRef,
    error: String,
}

/// What was copied, and what wasn't
#[derive(Serialize, ToSchema)]
pub struct CopyResult {
    copied: Vec<SyncRef>,
    failed: Vec<CopyFailure>,
}

/// Copy to or from another LEDPlayr
///
/// Copies each thing whole, replacing it if it's already there. The layout is copied
/// first, then the house, then everything else in the order the comparison lists them.
/// One that fails doesn't stop the rest.
#[utoipa::path(
    post,
    path = "/api/sync/copy",
    request_body(content = CopyRequest),
    responses(
        (status = 200, description = "What was copied, and what wasn't", body = CopyResult),
        (status = 400, description = "The address isn't valid", body = Status),
        (status = 409, description = "The two are different versions of LEDPlayr", body = Status),
        (status = 502, description = "The other LEDPlayr couldn't be reached", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Sync"
)]
pub async fn copy(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    Json(mut request): Json<CopyRequest>,
) -> Response {
    let url = match sync::normalise_address(&request.with) {
        Ok(url) => url,
        Err(e) => return APIError::BadRequest(e).into_response(),
    };
    let here = match copy::local_server(&state.lock().cfg) {
        Ok(here) => here,
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };
    request
        .items
        .sort_by(|a, b| (a.kind, &a.name).cmp(&(b.kind, &b.name)));
    request.items.dedup();

    let result = tokio::task::spawn_blocking(move || -> Result<CopyResult, APIError> {
        let there =
            ledplayr_client::Server::new(&url).map_err(|e| APIError::BadRequest(e.to_string()))?;
        let address = there.address().to_string();
        let theirs = copy::version_of(&there).map_err(unreachable)?;
        if theirs != sync::version() {
            return Err(APIError::Conflict(format!(
                "This LEDPlayr is version {} and the one at {address} is {theirs}. Update them \
                 to the same version, then copy again.",
                sync::version()
            )));
        }

        let (from, to) = match request.direction {
            Direction::Push => (&here, &there),
            Direction::Pull => (&there, &here),
        };
        let mut result = CopyResult {
            copied: Vec::new(),
            failed: Vec::new(),
        };
        for item in request.items {
            let outcome = if COPYABLE.contains(&item.kind) {
                copy::copy(from, to, &item)
            } else {
                Err(anyhow::anyhow!("This can't be copied yet"))
            };
            match outcome {
                Ok(()) => {
                    tracing::info!(
                        "Sync: copied {:?} {} ({:?} {address})",
                        item.kind,
                        item.name,
                        request.direction
                    );
                    result.copied.push(item);
                }
                Err(e) => result.failed.push(CopyFailure {
                    item,
                    error: format!("{e:#}"),
                }),
            }
        }
        Ok(result)
    })
    .await;

    match result {
        Ok(Ok(result)) => Json(result).into_response(),
        Ok(Err(e)) => e.into_response(),
        Err(e) => APIError::UnexpectedError(e.into()).into_response(),
    }
}
