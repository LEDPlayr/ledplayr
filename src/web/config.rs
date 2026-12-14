use std::sync::Arc;

use axum::{
    extract,
    response::{IntoResponse, Response},
    Json,
};
use chrono;
use parking_lot::Mutex;

use crate::{audio, bluetooth, clock, db, models::*, state::State};

use super::error::APIError;

/// List available timezones
///
/// List all available timezone names
#[utoipa::path(
    get,
    path = "/api/config/timezones",
    responses(
        (status = 200, description = "List of timezones", body = Vec<String>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Config"
)]
pub async fn list_timezones() -> Response {
    match clock::zoneinfo() {
        Some(base) => Json(clock::zones(base)).into_response(),
        None => APIError::UnexpectedError(clock::ClockError::NoZoneinfo.into()).into_response(),
    }
}

/// Set system time and timezone
///
/// Set the server's system time and timezone
#[utoipa::path(
    post,
    path = "/api/config/timezone",
    request_body(content = TimeAndTimezone),
    responses(
        (status = 200, description = "Time and timezone set successfully", body = Status),
        (status = 403, description = "Insufficient privileges", body = Status),
        (status = 400, description = "Invalid input", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Config"
)]
pub async fn set_timezone(Json(config): Json<TimeAndTimezone>) -> Response {
    let time = match chrono::DateTime::parse_from_rfc3339(&config.time) {
        Ok(time) => time.with_timezone(&chrono::Utc),
        Err(_) => return APIError::BadRequest("Invalid time format".into()).into_response(),
    };
    match clock::set(time, &config.timezone) {
        Ok(()) => APIError::Ok.into_response(),
        Err(e) => match e.downcast_ref::<clock::ClockError>() {
            Some(clock::ClockError::NotAllowed) => APIError::Forbidden(e.to_string()),
            Some(clock::ClockError::NotAZone(_)) => APIError::BadRequest(e.to_string()),
            _ => APIError::UnexpectedError(e),
        }
        .into_response(),
    }
}

/// Get current server time and timezone
///
/// Get the server's current local time and timezone
#[utoipa::path(
    get,
    path = "/api/config/timezone",
    responses(
        (status = 200, description = "Current time and timezone", body = TimeAndTimezone),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Config"
)]
pub async fn get_current_time_and_timezone() -> Response {
    let now = chrono::Local::now();
    let time = now.to_rfc3339();

    let timezone = clock::current_zone().unwrap_or_else(|| "Unknown".into());

    Json(TimeAndTimezone { time, timezone }).into_response()
}

/// List available Bluetooth devices
///
/// Returns a list of discoverable Bluetooth devices
#[utoipa::path(
    get,
    path = "/api/config/bluetooth/devices",
    responses(
        (status = 200, description = "List of Bluetooth devices", body = Vec<BluetoothDevice>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Config"
)]
pub async fn list_bluetooth_devices(
    extract::State(_state): extract::State<Arc<Mutex<State>>>,
) -> Response {
    match bluetooth::list_devices().await {
        Ok(devices) => Json(devices).into_response(),
        Err(e) => {
            APIError::UnexpectedError(anyhow::anyhow!("Failed to list Bluetooth devices: {}", e))
                .into_response()
        }
    }
}

/// Connect to a Bluetooth device
///
/// Connect to the specified Bluetooth device by MAC address
#[utoipa::path(
    post,
    path = "/api/config/bluetooth/connect",
    request_body(content = BluetoothConnect),
    responses(
        (status = 200, description = "Device connected successfully", body = Status),
        (status = 400, description = "Invalid MAC address or device not found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Config"
)]
pub async fn connect_bluetooth_device(
    extract::State(_state): extract::State<Arc<Mutex<State>>>,
    Json(request): Json<BluetoothConnect>,
) -> Response {
    match bluetooth::connect(&request.mac_address).await {
        Ok(_) => APIError::Ok.into_response(),
        Err(e) => {
            APIError::BadRequest(format!("Failed to connect to device: {}", e)).into_response()
        }
    }
}

/// Disconnect from a Bluetooth device
///
/// Disconnect from the specified Bluetooth device by MAC address
#[utoipa::path(
    post,
    path = "/api/config/bluetooth/disconnect",
    request_body(content = BluetoothConnect),
    responses(
        (status = 200, description = "Device disconnected successfully", body = crate::models::Status),
        (status = 400, description = "Invalid MAC address or device not found", body = crate::models::Status),
        (status = 500, description = "Something went wrong", body = crate::models::Status)
    ),
    tag = "Config"
)]
pub async fn disconnect_bluetooth_device(
    extract::State(_state): extract::State<Arc<Mutex<State>>>,
    Json(request): Json<BluetoothConnect>,
) -> Response {
    match bluetooth::disconnect(&request.mac_address).await {
        Ok(_) => APIError::Ok.into_response(),
        Err(e) => {
            APIError::BadRequest(format!("Failed to disconnect from device: {}", e)).into_response()
        }
    }
}

/// The device shows play on
fn chosen_device(state: &Mutex<State>) -> anyhow::Result<Option<String>> {
    db::get_setting(&mut state.lock().db_conn, db::AUDIO_DEVICE)
}

/// List available audio devices
///
/// Returns a list of available audio output devices, with the one shows play on marked
#[utoipa::path(
    get,
    path = "/api/config/audio/devices",
    responses(
        (status = 200, description = "List of audio devices", body = Vec<AudioDevice>),
        (status = 500, description = "Something went wrong", body = crate::models::Status)
    ),
    tag = "Config"
)]
pub async fn list_audio_devices(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
) -> Response {
    let chosen = match chosen_device(&state) {
        Ok(chosen) => chosen,
        Err(e) => return APIError::UnexpectedError(e).into_response(),
    };
    match audio::list_devices(chosen.as_deref()).await {
        Ok(devices) => Json(devices).into_response(),
        Err(e) => APIError::UnexpectedError(anyhow::anyhow!("Failed to list audio devices: {}", e))
            .into_response(),
    }
}

/// Set default audio device
///
/// Choose the audio device shows play on. It's kept until it's changed.
#[utoipa::path(
    post,
    path = "/api/config/audio/default",
    request_body(content = SetDefaultAudio),
    responses(
        (status = 200, description = "Default audio device set successfully", body = Status),
        (status = 400, description = "Invalid device name or device not found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Config"
)]
pub async fn set_default_audio_device(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    Json(request): Json<SetDefaultAudio>,
) -> Response {
    let devices = match audio::list_devices(None).await {
        Ok(devices) => devices,
        Err(e) => {
            return APIError::UnexpectedError(anyhow::anyhow!(
                "Failed to validate audio devices: {}",
                e
            ))
            .into_response()
        }
    };
    if !devices.iter().any(|d| d.name == request.device_name) {
        return APIError::BadRequest("Audio device not found".into()).into_response();
    }
    // The system's own output is what plays when nothing's chosen
    let device = Some(request.device_name.as_str()).filter(|d| *d != audio::SYSTEM_DEFAULT);
    match db::set_setting(&mut state.lock().db_conn, db::AUDIO_DEVICE, device) {
        Ok(()) => APIError::Ok.into_response(),
        Err(e) => APIError::UnexpectedError(e).into_response(),
    }
}

/// Read or set the volume of the device shows play on, off the async runtime
async fn volume(state: &Mutex<State>, set: Option<SetVolume>) -> Result<Option<Volume>, APIError> {
    let device = chosen_device(state)
        .map_err(APIError::UnexpectedError)?
        .unwrap_or_else(|| audio::SYSTEM_DEFAULT.into());
    tokio::task::spawn_blocking(move || match set {
        Some(set) => audio::set_volume(&device, set.level, set.muted),
        None => audio::get_volume(&device),
    })
    .await
    .map_err(|e| APIError::UnexpectedError(e.into()))?
    .map_err(|e| APIError::UnexpectedError(e.context("Can't reach the sound card's mixer")))
}

/// Get the volume
///
/// The system volume of the device shows play on, or null if it hasn't one LEDPlayr can set
#[utoipa::path(
    get,
    path = "/api/config/audio/volume",
    responses(
        (status = 200, description = "The volume", body = Option<Volume>),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Config"
)]
pub async fn get_volume(extract::State(state): extract::State<Arc<Mutex<State>>>) -> Response {
    match volume(&state, None).await {
        Ok(volume) => Json(volume).into_response(),
        Err(e) => e.into_response(),
    }
}

/// Set the volume
///
/// Set the system volume of the device shows play on, or mute or unmute it
#[utoipa::path(
    put,
    path = "/api/config/audio/volume",
    request_body(content = SetVolume),
    responses(
        (status = 200, description = "The volume it's now at", body = Option<Volume>),
        (status = 400, description = "The level isn't from 0 to 1", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Config"
)]
pub async fn set_volume(
    extract::State(state): extract::State<Arc<Mutex<State>>>,
    Json(request): Json<SetVolume>,
) -> Response {
    if request.level.is_some_and(|l| !(0.0..=1.0).contains(&l)) {
        return APIError::BadRequest("The volume must be from 0 to 1".into()).into_response();
    }
    match volume(&state, Some(request)).await {
        Ok(volume) => Json(volume).into_response(),
        Err(e) => e.into_response(),
    }
}
