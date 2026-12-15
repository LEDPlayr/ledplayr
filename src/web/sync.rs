use axum::{extract, Json};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::{
    models::Status,
    sync::{
        self,
        copy::{self, Direction},
        Comparison, SyncManifest, SyncRef,
    },
    web::{
        error::{APIError, Reply},
        AppState,
    },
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
pub async fn get_manifest(extract::State(state): AppState) -> Reply<SyncManifest> {
    Ok(Json(
        tokio::task::spawn_blocking(move || sync::manifest(&state)).await??,
    ))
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
    extract::State(state): AppState,
    extract::Query(CompareWith { with }): extract::Query<CompareWith>,
) -> Reply<Comparison> {
    let url = sync::normalise_address(&with).map_err(APIError::BadRequest)?;
    let comparison = tokio::task::spawn_blocking(move || -> Result<Comparison, APIError> {
        let server =
            ledplayr_client::Server::new(&url).map_err(|e| APIError::BadRequest(e.to_string()))?;
        let address = server.address().to_string();
        let there: SyncManifest = server
            .get("/api/sync/manifest")
            .map_err(unreachable)?
            .expect(&format!("ask {address} what it has"))
            .map_err(|e| APIError::BadGateway(format!("{e:#}")))?;

        let here = sync::manifest(&state)?;
        same_version(&here.version, &there.version, &address, "compare")?;
        Ok(Comparison {
            address,
            version: here.version,
            items: sync::compare(&here.items, &there.items),
        })
    })
    .await??;
    Ok(Json(comparison))
}

/// Two LEDPlayrs only sync if they're the same version, as what they store may differ.
/// `then` is what to do again once they are, such as "compare".
fn same_version(here: &str, there: &str, address: &str, then: &str) -> Result<(), APIError> {
    if here == there {
        return Ok(());
    }
    Err(APIError::Conflict(format!(
        "This LEDPlayr is version {here} and the one at {address} is {there}. Update them to \
         the same version, then {then} again."
    )))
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
    extract::State(state): AppState,
    Json(mut request): Json<CopyRequest>,
) -> Reply<CopyResult> {
    let url = sync::normalise_address(&request.with).map_err(APIError::BadRequest)?;
    let here = copy::local_server(&state.cfg)?;
    request
        .items
        .sort_by(|a, b| (a.kind, &a.name).cmp(&(b.kind, &b.name)));
    request.items.dedup();

    let result = tokio::task::spawn_blocking(move || -> Result<CopyResult, APIError> {
        let cfg = &state.cfg;
        let there =
            ledplayr_client::Server::new(&url).map_err(|e| APIError::BadRequest(e.to_string()))?;
        let address = there.address().to_string();
        let theirs = copy::version_of(&there).map_err(unreachable)?;
        same_version(&sync::version(), &theirs, &address, "copy")?;

        let (from, to) = match request.direction {
            Direction::Push => (&here, &there),
            Direction::Pull => (&there, &here),
        };
        let mut result = CopyResult {
            copied: Vec::new(),
            failed: Vec::new(),
        };
        for item in request.items {
            match copy::copy(cfg, from, to, &item) {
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
    .await??;
    Ok(Json(result))
}
