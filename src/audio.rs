use anyhow::{Error, Result};
use rodio::{
    cpal,
    cpal::traits::{DeviceTrait, HostTrait},
    DeviceSinkBuilder,
};
use std::io::BufReader;
use std::thread;
use std::{fs::File, time::Duration};
use tokio_util::sync::CancellationToken;

use crate::models::AudioDevice;

/// ALSA plugin devices that are offered alongside the physical cards
const VIRTUAL_DEVICES: [&str; 4] = ["pipewire", "pulse", "jack", "oss"];

/// Map an ALSA device to the name we expose, or `None` if it shouldn't be listed
///
/// cpal enumerates every ALSA PCM, many of which share a description (e.g. the
/// `hw` and `plughw` variants of a card), so descriptions can't identify a
/// device. Expose one entry per card, its first `plughw` device, under the card
/// name. These are the names already saved as `default_device` in config files.
fn exposed_name(pcm_id: &str, description: &str) -> Option<String> {
    if VIRTUAL_DEVICES.contains(&pcm_id) {
        return Some(pcm_id.to_string());
    }

    let card = pcm_id
        .strip_prefix("plughw:CARD=")?
        .strip_suffix(",DEV=0")?;
    // Cards are listed by both ID and index, only keep the latter
    card.parse::<u32>().ok()?;

    // The description is formatted as "<card name>, <device name>"
    let name = description
        .split_once(", ")
        .map_or(description, |(card_name, _)| card_name);
    Some(name.to_string())
}

fn output_devices() -> Result<Vec<(String, rodio::Device)>> {
    let host = cpal::default_host();

    // ALSA doesn't always enumerate "default" so add it explicitly
    let mut devices: Vec<_> = host
        .default_output_device()
        .map(|d| ("default".to_string(), d))
        .into_iter()
        .collect();

    for device in host.output_devices()? {
        let id = device.id()?;
        let description = device.description()?;
        if let Some(name) = exposed_name(id.id(), description.name()) {
            devices.push((name, device));
        }
    }

    Ok(devices)
}

pub async fn list_devices() -> Result<Vec<AudioDevice>> {
    Ok(output_devices()?
        .into_iter()
        .map(|(name, _)| AudioDevice {
            name,
            is_default: false,
        })
        .collect())
}

pub fn play_audio(file_path: &str, device_name: Option<&str>, cancel: CancellationToken) {
    let file_path = file_path.to_string();
    let device_name = device_name.map(|s| s.to_string());

    thread::spawn(move || {
        let file = BufReader::new(File::open(&file_path)?);

        let builder = if let Some(ref device_name) = device_name {
            tracing::info!(
                "Starting audio playback of {} on {}",
                file_path,
                device_name
            );

            let (_, device) = output_devices()?
                .into_iter()
                .find(|(name, _)| name == device_name)
                .ok_or_else(|| anyhow::anyhow!("Audio device '{}' not found", device_name))?;
            DeviceSinkBuilder::from_device(device)?
        } else {
            tracing::info!("Starting audio playback of {} on <default>", file_path);

            DeviceSinkBuilder::from_default_device()?
        };

        let mut stream_handle = builder.open_stream()?;
        stream_handle.log_on_drop(false);

        let player = rodio::play(stream_handle.mixer(), file).unwrap();

        while !cancel.is_cancelled() && !player.empty() {
            thread::sleep(Duration::from_millis(500));
        }
        player.stop();

        tracing::info!("Finished audio playback");

        Ok::<(), Error>(())
    });
}

#[cfg(test)]
mod tests {
    use super::exposed_name;

    #[test]
    fn exposes_one_entry_per_card() {
        let description = "USB Audio, USB Audio Analog";

        assert_eq!(
            exposed_name("plughw:CARD=1,DEV=0", description).as_deref(),
            Some("USB Audio")
        );
        assert_eq!(exposed_name("hw:CARD=1,DEV=0", description), None);
        assert_eq!(exposed_name("plughw:CARD=1,DEV=3", description), None);
        assert_eq!(exposed_name("plughw:CARD=Audio,DEV=0", description), None);
    }

    #[test]
    fn exposes_virtual_devices_by_id() {
        assert_eq!(
            exposed_name("pipewire", "PipeWire Sound Server").as_deref(),
            Some("pipewire")
        );
        assert_eq!(exposed_name("null", "Discard all samples"), None);
    }
}
