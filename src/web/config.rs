use std::sync::Arc;

use axum::{
    extract,
    response::{IntoResponse, Response},
    Json,
};
use chrono;
use parking_lot::Mutex;

use crate::{audio, bluetooth, db, models::*, state::State};

use super::error::APIError;

fn get_zoneinfo_base() -> Option<String> {
    let possible_dirs = [
        "/usr/share/zoneinfo",
        "/usr/share/lib/zoneinfo",
        "/usr/lib/zoneinfo",
        "/usr/local/etc/zoneinfo",
        "/etc/zoneinfo",
    ];

    for dir in possible_dirs {
        if std::path::Path::new(dir).exists() {
            return Some(dir.to_string());
        }
    }
    None
}

/// Whether a name could be a timezone, such as `Europe/London` or `Etc/GMT+1`. Real
/// ones never have a dot, which also leaves out the folder's other files, such as
/// `zone.tab`, and can't climb out of the folder with `..`.
fn is_zone_name(name: &str) -> bool {
    !name.is_empty()
        && name.split('/').all(|part| {
            !part.is_empty()
                && part
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '+'))
        })
}

/// The file for a timezone in the zoneinfo folder, if it's a timezone that's there
fn zone_file(base: &std::path::Path, name: &str) -> Option<std::path::PathBuf> {
    let path = base.join(name);
    (is_zone_name(name) && path.is_file()).then_some(path)
}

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
pub async fn list_timezones(extract::State(_state): extract::State<Arc<Mutex<State>>>) -> Response {
    fn collect_timezones(dir: &std::path::Path, prefix: &str, timezones: &mut Vec<String>) {
        if let Ok(entries) = std::fs::read_dir(dir) {
            for entry in entries.flatten() {
                if let Ok(name) = entry.file_name().into_string() {
                    let full_name = if prefix.is_empty() {
                        name.clone()
                    } else {
                        format!("{}/{}", prefix, name)
                    };
                    if entry.file_type().map(|ft| ft.is_file()).unwrap_or(false) {
                        if is_zone_name(&full_name) {
                            timezones.push(full_name);
                        }
                    } else if entry.file_type().map(|ft| ft.is_dir()).unwrap_or(false) {
                        collect_timezones(&entry.path(), &full_name, timezones);
                    }
                }
            }
        }
    }

    if let Some(base) = get_zoneinfo_base() {
        let path = std::path::Path::new(&base);
        let mut timezones = Vec::new();
        collect_timezones(path, "", &mut timezones);
        timezones.sort();
        return Json(timezones).into_response();
    }

    APIError::UnexpectedError(anyhow::anyhow!("No timezone directory found")).into_response()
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
    // Check privileges
    let has_cap = caps::has_cap(
        None,
        caps::CapSet::Effective,
        caps::Capability::CAP_SYS_TIME,
    )
    .unwrap_or(false);
    let is_root = std::process::Command::new("id")
        .arg("-u")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim() == "0")
        .unwrap_or(false);

    if !has_cap && !is_root {
        return APIError::Forbidden("Insufficient privileges to set system time".into())
            .into_response();
    }

    // Validate timezone
    let Some(base) = get_zoneinfo_base() else {
        return APIError::Forbidden("Unable to find zoneinfo".into()).into_response();
    };
    let Some(tz_path) = zone_file(std::path::Path::new(&base), &config.timezone) else {
        return APIError::BadRequest("Invalid timezone".into()).into_response();
    };

    // Parse time
    let time = match chrono::DateTime::parse_from_rfc3339(&config.time) {
        Ok(dt) => dt.with_timezone(&chrono::Utc),
        Err(_) => return APIError::BadRequest("Invalid time format".into()).into_response(),
    };

    // Set time
    let time_cmd = std::process::Command::new("date")
        .arg("-s")
        .arg(time.format("%Y-%m-%d %H:%M:%S").to_string())
        .output();

    match time_cmd {
        Ok(output) if output.status.success() => {}
        _ => {
            return APIError::UnexpectedError(anyhow::anyhow!("Failed to set time")).into_response()
        }
    }

    // Set timezone
    let tz_cmd = std::process::Command::new("ln")
        .arg("-sf")
        .arg(tz_path)
        .arg("/etc/localtime")
        .output();

    match tz_cmd {
        Ok(output) if output.status.success() => {}
        _ => {
            return APIError::UnexpectedError(anyhow::anyhow!("Failed to set timezone"))
                .into_response()
        }
    }

    APIError::Ok.into_response()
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

    let timezone = if let Ok(link) = std::fs::read_link("/etc/localtime") {
        if let Some(base) = get_zoneinfo_base() {
            if let Ok(relative) = link.strip_prefix(&base) {
                relative.to_string_lossy().to_string()
            } else {
                "Unknown".to_string()
            }
        } else {
            "Unknown".to_string()
        }
    } else {
        "Unknown".to_string()
    };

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_timezones_are_accepted() {
        let base = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(base.path().join("America/Argentina")).unwrap();
        std::fs::create_dir_all(base.path().join("Etc")).unwrap();
        for zone in [
            "UTC",
            "America/Argentina/Buenos_Aires",
            "Etc/GMT+1",
            "zone.tab",
        ] {
            std::fs::write(base.path().join(zone), "TZif").unwrap();
        }

        for zone in ["UTC", "America/Argentina/Buenos_Aires", "Etc/GMT+1"] {
            assert_eq!(zone_file(base.path(), zone), Some(base.path().join(zone)));
        }
        for bad in [
            "../../etc/passwd",
            "/etc/passwd",
            "America/../../etc/passwd",
            "America//Argentina",
            "zone.tab",
            "America",
            "Europe/London",
            "",
        ] {
            assert_eq!(zone_file(base.path(), bad), None, "{bad}");
        }
    }
}
