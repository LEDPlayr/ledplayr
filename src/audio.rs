use anyhow::Result;
use cpal::traits::HostTrait;
use rodio::DeviceTrait;

use crate::models::AudioDevice;

pub async fn list_devices() -> Result<Vec<AudioDevice>> {
    let host = cpal::default_host();
    let mut devices = Vec::new();

    let output_devices = host.output_devices()?;

    for device in output_devices {
        let name = device.name()?;

        devices.push(AudioDevice {
            name: name.clone(),
            is_default: false,
        });
    }

    Ok(devices)
}
