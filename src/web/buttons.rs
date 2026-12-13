use std::sync::Arc;

use axum::{
    body::Bytes,
    extract,
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::{
    button::{self, Ack, Outcome, Source},
    db::{
        self,
        models::{Button, ButtonSettings, PressKind},
    },
    models::Status,
    state::State,
};

use super::error::APIError;

/// A serial port that buttons are heard through, from the config
#[derive(Serialize, ToSchema)]
pub struct Receiver {
    pub name: String,
    pub device: String,
    /// Whether its port is open now
    pub open: bool,
}

/// A button's settings, and its key if it's being given one
#[derive(Deserialize, ToSchema)]
pub struct PutButton {
    #[serde(flatten)]
    pub settings: ButtonSettings,
    /// Left out to keep its key, or give a new button a new one
    pub key: Option<String>,
}

/// Trying a press from the UI
#[derive(Deserialize, ToSchema)]
pub struct TryPress {
    #[serde(default)]
    pub kind: PressKind,
}

/// What came of trying a press
#[derive(Serialize, ToSchema)]
pub struct Tried {
    /// Whether it did something
    pub done: bool,
}

fn new_key() -> Result<String, APIError> {
    button::new_key().map_err(|e| APIError::UnexpectedError(e.into()))
}

/// List all buttons
#[utoipa::path(
    get,
    path = "/api/buttons",
    responses(
        (status = 200, description = "List of buttons", body = Vec<Button>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Buttons"
)]
pub async fn list_buttons(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let mut state = state.lock();
    match db::get_buttons(&mut state.db_conn) {
        Ok(m) => Json(m).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// List receivers
///
/// The serial ports buttons are heard through, from the config, and whether each is open
#[utoipa::path(
    get,
    path = "/api/buttons/receivers",
    responses(
        (status = 200, description = "The receivers", body = Vec<Receiver>),
    ),
    tag = "Buttons"
)]
pub async fn list_receivers(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    let state = state.lock();
    let receivers: Vec<Receiver> = state
        .cfg
        .receivers
        .iter()
        .flatten()
        .map(|r| Receiver {
            name: r.name.clone(),
            device: r.device.clone(),
            open: state.buttons.open.contains(&r.name),
        })
        .collect();
    Json(receivers).into_response()
}

/// A message from a button
///
/// For buttons on the network. The body is a message as in docs/ButtonProtocol.md. A press
/// is answered with its acknowledgement, a status report with 204, or 403 if it's refused.
#[utoipa::path(
    post,
    path = "/api/buttons/message",
    request_body(content = String, content_type = "application/json"),
    responses(
        (status = 200, description = "A press's acknowledgement", body = Ack),
        (status = 204, description = "The status report was taken"),
        (status = 400, description = "The message couldn't be read", body = Status),
        (status = 403, description = "The status report was refused", body = Status)
    ),
    tag = "Buttons"
)]
pub async fn button_message(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    body: Bytes,
) -> Response {
    if body.len() > button::MAX_LINE {
        return APIError::BadRequest(format!("The message is over {} bytes", button::MAX_LINE))
            .into_response();
    }
    let message = match button::parse(&body) {
        Ok(message) => message,
        Err(e) => {
            return APIError::BadRequest(format!("The message can't be read: {e}")).into_response()
        }
    };
    match button::handle(&state, &Source::Http, message).await {
        Outcome::Ack(ack) => Json(ack).into_response(),
        Outcome::Status { accepted: true } => StatusCode::NO_CONTENT.into_response(),
        Outcome::Status { accepted: false } => {
            APIError::Forbidden("unknown".into()).into_response()
        }
    }
}

/// Get a button
#[utoipa::path(
    get,
    path = "/api/button/{button}",
    params(
        ("button" = i32, Path, description = "The ID of the button")
    ),
    responses(
        (status = 200, description = "The requested button", body = Button),
        (status = 404, description = "Unknown button", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Buttons"
)]
pub async fn get_button(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(button_id): extract::Path<i32>,
) -> Response {
    let mut state = state.lock();
    match db::get_button(&mut state.db_conn, button_id) {
        Ok(Some(d)) => Json(d).into_response(),
        Ok(None) => APIError::NotFound(format!("Button {button_id}")).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Add a button
///
/// Gives it the next free ID and a new key, for its firmware
#[utoipa::path(
    post,
    path = "/api/button",
    request_body(content = ButtonSettings),
    responses(
        (status = 201, description = "The button that was added", body = Button),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Buttons"
)]
pub async fn new_button(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    Json(settings): Json<ButtonSettings>,
) -> Response {
    let key = match new_key() {
        Ok(key) => key,
        Err(e) => return e.into_response(),
    };
    let mut state = state.lock();
    match db::add_button(&mut state.db_conn, &settings, &key) {
        Ok(b) => (StatusCode::CREATED, Json(b)).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Change a button, or add it with this ID
///
/// Its key is kept unless one is given. Sync uses this to copy a button with its key.
#[utoipa::path(
    put,
    path = "/api/button/{button}",
    params(
        ("button" = i32, Path, description = "The ID of the button")
    ),
    request_body(content = PutButton),
    responses(
        (status = 200, description = "The button as it is now", body = Button),
        (status = 400, description = "The ID or key isn't allowed", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Buttons"
)]
pub async fn update_button(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(button_id): extract::Path<i32>,
    Json(put): Json<PutButton>,
) -> Response {
    if !(1..=db::MAX_BUTTON_ID).contains(&button_id) {
        return APIError::BadRequest(format!("A button's ID is from 1 to {}", db::MAX_BUTTON_ID))
            .into_response();
    }
    if let Some(key) = &put.key {
        if key.len() != 22 || !key.bytes().all(|b| b.is_ascii_alphanumeric()) {
            return APIError::BadRequest("A key is 22 letters and digits".into()).into_response();
        }
    }
    // Made before it's known whether it's needed, so the lock isn't held reading it
    let fresh = match new_key() {
        Ok(key) => key,
        Err(e) => return e.into_response(),
    };
    let mut state = state.lock();
    match db::put_button(
        &mut state.db_conn,
        button_id,
        &put.settings,
        put.key.as_deref(),
        || fresh,
    ) {
        Ok(b) => Json(b).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Give a button a new key
///
/// The old key stops working at once
#[utoipa::path(
    post,
    path = "/api/button/{button}/key",
    params(
        ("button" = i32, Path, description = "The ID of the button")
    ),
    responses(
        (status = 200, description = "The button, with its new key", body = Button),
        (status = 404, description = "There's no such button", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Buttons"
)]
pub async fn new_button_key(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(button_id): extract::Path<i32>,
) -> Response {
    let key = match new_key() {
        Ok(key) => key,
        Err(e) => return e.into_response(),
    };
    let mut state = state.lock();
    match db::set_button_key(&mut state.db_conn, button_id, &key) {
        Ok(Some(b)) => Json(b).into_response(),
        Ok(None) => APIError::NotFound(format!("Button {button_id}")).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Try a press
///
/// Does what a kind of press does, as if the button had been pressed
#[utoipa::path(
    post,
    path = "/api/button/{button}/press",
    params(
        ("button" = i32, Path, description = "The ID of the button")
    ),
    request_body(content = TryPress),
    responses(
        (status = 200, description = "Whether it did something", body = Tried),
        (status = 404, description = "There's no such button", body = Status)
    ),
    tag = "Buttons"
)]
pub async fn try_press(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(button_id): extract::Path<i32>,
    Json(press): Json<TryPress>,
) -> Response {
    match button::try_press(&state, button_id, press.kind).await {
        Some(done) => Json(Tried { done }).into_response(),
        None => APIError::NotFound(format!("Button {button_id}")).into_response(),
    }
}

/// Delete a button
#[utoipa::path(
    delete,
    path = "/api/button/{button}",
    params(
        ("button" = i32, Path, description = "The ID of the button")
    ),
    responses(
        (status = 200, description = "The requested button was deleted", body = Status),
        (status = 404, description = "The button wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Buttons"
)]
pub async fn del_button(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    extract::Path(button_id): extract::Path<i32>,
) -> Response {
    let mut state = state.lock();
    match db::del_button(&mut state.db_conn, button_id) {
        Ok(Some(_)) => APIError::Ok.into_response(),
        Ok(None) => APIError::NotFound(format!("Button {button_id}")).into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}
