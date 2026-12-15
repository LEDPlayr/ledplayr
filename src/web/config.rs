use axum::{extract, Json};

use crate::{
    audio, bluetooth, clock, db,
    models::*,
    state::State,
    web::{
        error::{ok, APIError, Reply},
        AppState,
    },
};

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
pub async fn list_timezones() -> Reply<Vec<String>> {
    let base = clock::zoneinfo().ok_or(anyhow::Error::from(clock::ClockError::NoZoneinfo))?;
    Ok(Json(clock::zones(base)))
}

/// Set system time and timezone
///
/// Set the server's system time and timezone
#[utoipa::path(
    put,
    path = "/api/config/time",
    request_body(content = SetTime),
    responses(
        (status = 200, description = "Time and timezone set successfully", body = Status),
        (status = 403, description = "Insufficient privileges", body = Status),
        (status = 400, description = "Invalid input", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Config"
)]
pub async fn set_time(Json(config): Json<SetTime>) -> Reply<Status> {
    let time = chrono::NaiveDateTime::parse_from_str(&config.time, "%Y-%m-%dT%H:%M:%S")
        .or_else(|_| chrono::NaiveDateTime::parse_from_str(&config.time, "%Y-%m-%dT%H:%M"))
        .map_err(|_| {
            APIError::BadRequest(
                "The time should be like 2026-12-14T17:00:00, without a zone".into(),
            )
        })?;
    clock::set(time, &config.timezone).map_err(|e| match e.downcast_ref() {
        Some(clock::ClockError::NotAllowed) => APIError::Forbidden(e.to_string()),
        Some(clock::ClockError::NotAZone(_)) => APIError::BadRequest(e.to_string()),
        _ => APIError::UnexpectedError(e),
    })?;
    ok()
}

/// Get current server time and timezone
///
/// Get the server's current local time and timezone
#[utoipa::path(
    get,
    path = "/api/config/time",
    responses(
        (status = 200, description = "Current time and timezone", body = TimeAndTimezone),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Config"
)]
pub async fn get_time() -> Json<TimeAndTimezone> {
    Json(TimeAndTimezone {
        time: chrono::Local::now().to_rfc3339(),
        timezone: clock::current_zone().unwrap_or_else(|| "Unknown".into()),
    })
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
pub async fn list_bluetooth_devices() -> Reply<Vec<BluetoothDevice>> {
    let devices = bluetooth::list_devices()
        .await
        .map_err(|e| anyhow::anyhow!("Failed to list Bluetooth devices: {e}"))?;
    Ok(Json(devices))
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
pub async fn connect_bluetooth_device(Json(request): Json<BluetoothConnect>) -> Reply<Status> {
    bluetooth::connect(&request.mac_address)
        .await
        .map_err(|e| APIError::BadRequest(format!("Failed to connect to device: {e}")))?;
    ok()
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
pub async fn disconnect_bluetooth_device(Json(request): Json<BluetoothConnect>) -> Reply<Status> {
    bluetooth::disconnect(&request.mac_address)
        .await
        .map_err(|e| APIError::BadRequest(format!("Failed to disconnect from device: {e}")))?;
    ok()
}

/// The device shows play on
fn chosen_device(state: &State) -> anyhow::Result<Option<String>> {
    db::get_setting(&mut state.db.lock(), db::AUDIO_DEVICE)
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
pub async fn list_audio_devices(extract::State(state): AppState) -> Reply<Vec<AudioDevice>> {
    let chosen = chosen_device(&state)?;
    let devices = audio::list_devices(chosen.as_deref())
        .await
        .map_err(|e| anyhow::anyhow!("Failed to list audio devices: {e}"))?;
    Ok(Json(devices))
}

/// Choose the audio device
///
/// Choose the audio device shows play on. It's kept until it's changed.
#[utoipa::path(
    put,
    path = "/api/config/audio/device",
    request_body(content = SetDefaultAudio),
    responses(
        (status = 200, description = "Default audio device set successfully", body = Status),
        (status = 400, description = "Invalid device name or device not found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Config"
)]
pub async fn set_audio_device(
    extract::State(state): AppState,
    Json(request): Json<SetDefaultAudio>,
) -> Reply<Status> {
    let devices = audio::list_devices(None)
        .await
        .map_err(|e| anyhow::anyhow!("Failed to validate audio devices: {e}"))?;
    if !devices.iter().any(|d| d.name == request.device_name) {
        return Err(APIError::BadRequest("Audio device not found".into()));
    }
    // The system's own output is what plays when nothing's chosen
    let device = Some(request.device_name.as_str()).filter(|d| *d != audio::SYSTEM_DEFAULT);
    db::set_setting(&mut state.db.lock(), db::AUDIO_DEVICE, device)?;
    ok()
}

/// Read or set the volume of the device shows play on, off the async runtime
async fn volume(state: &State, set: Option<SetVolume>) -> Reply<Option<Volume>> {
    let device = chosen_device(state)?.unwrap_or_else(|| audio::SYSTEM_DEFAULT.into());
    let volume = tokio::task::spawn_blocking(move || match set {
        Some(set) => audio::set_volume(&device, set.level, set.muted),
        None => audio::get_volume(&device),
    })
    .await?
    .map_err(|e| e.context("Can't reach the sound card's mixer"))?;
    Ok(Json(volume))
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
pub async fn get_volume(extract::State(state): AppState) -> Reply<Option<Volume>> {
    volume(&state, None).await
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
    extract::State(state): AppState,
    Json(request): Json<SetVolume>,
) -> Reply<Option<Volume>> {
    if request.level.is_some_and(|l| !(0.0..=1.0).contains(&l)) {
        return Err(APIError::BadRequest(
            "The volume must be from 0 to 1".into(),
        ));
    }
    volume(&state, Some(request)).await
}
