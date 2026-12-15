use anyhow::Result;
use rodio::{
    cpal,
    cpal::traits::{DeviceTrait, HostTrait},
    mixer::Mixer,
    DeviceSinkBuilder, MixerDeviceSink, Player,
};
use std::io::BufReader;
use std::thread;
use std::{fs::File, sync::mpsc};

use crate::models::{AudioDevice, Volume};

/// ALSA plugin devices that are offered alongside the physical cards
const VIRTUAL_DEVICES: [&str; 4] = ["pipewire", "pulse", "jack", "oss"];

/// What the system's own output is called, used when none has been chosen
pub const SYSTEM_DEFAULT: &str = "default";

/// An output, as it's offered on the Settings page
struct Listed {
    name: String,
    /// The sound card's number, for a card's own output
    card: Option<u32>,
    device: rodio::Device,
}

/// Map an ALSA device to the name we expose, and its card's number, or `None` if it
/// shouldn't be listed
///
/// cpal enumerates every ALSA PCM, many of which share a description (e.g. the
/// `hw` and `plughw` variants of a card), so descriptions can't identify a
/// device. Expose one entry per card, its first `plughw` device, under the card
/// name.
fn exposed_name(pcm_id: &str, description: &str) -> Option<(String, Option<u32>)> {
    if VIRTUAL_DEVICES.contains(&pcm_id) {
        return Some((pcm_id.to_string(), None));
    }

    let card = pcm_id
        .strip_prefix("plughw:CARD=")?
        .strip_suffix(",DEV=0")?;
    // Cards are listed by both ID and index, only keep the latter
    let card = card.parse::<u32>().ok()?;

    // The description is formatted as "<card name>, <device name>"
    let name = description
        .split_once(", ")
        .map_or(description, |(card_name, _)| card_name);
    Some((name.to_string(), Some(card)))
}

fn outputs() -> Result<Vec<Listed>> {
    let host = cpal::default_host();

    // ALSA doesn't always enumerate "default" so add it explicitly
    let mut outputs: Vec<_> = host
        .default_output_device()
        .map(|device| Listed {
            name: SYSTEM_DEFAULT.into(),
            card: None,
            device,
        })
        .into_iter()
        .collect();

    for device in host.output_devices()? {
        let id = device.id()?;
        let description = device.description()?;
        if let Some((name, card)) = exposed_name(id.id(), description.name()) {
            outputs.push(Listed { name, card, device });
        }
    }

    Ok(outputs)
}

/// Every output, with `chosen` marked, or the system's own if nothing's chosen
pub async fn list_devices(chosen: Option<&str>) -> Result<Vec<AudioDevice>> {
    let chosen = chosen.unwrap_or(SYSTEM_DEFAULT);
    Ok(outputs()?
        .into_iter()
        .map(|o| AudioDevice {
            is_default: o.name == chosen,
            name: o.name,
        })
        .collect())
}

/// The controls a card's volume is usually set with, in the order they're looked for
const VOLUME_CONTROLS: [&str; 6] = [
    "Master",
    "PCM",
    "Speaker",
    "Headphone",
    "Digital",
    "Analogue",
];

/// The mixer for an output: a card's own, or for anything else, the one of that name if
/// there is one, such as PipeWire's, or else the system's
fn mixer_for(output: &str) -> Result<alsa::Mixer> {
    if let Some(card) = outputs()?
        .into_iter()
        .find(|o| o.name == output)
        .and_then(|o| o.card)
    {
        return Ok(alsa::Mixer::new(&format!("hw:{card}"), false)?);
    }
    alsa::Mixer::new(output, false)
        .or_else(|_| alsa::Mixer::new(SYSTEM_DEFAULT, false))
        .map_err(Into::into)
}

/// The control that sets the output's volume, by name, if it has one
fn volume_control(mixer: &alsa::Mixer) -> Option<alsa::mixer::Selem<'_>> {
    let controls: Vec<_> = mixer
        .iter()
        .filter_map(alsa::mixer::Selem::new)
        .filter(|s| s.has_playback_volume())
        .collect();
    let named =
        |s: &alsa::mixer::Selem| s.get_id().get_name().map(str::to_owned).unwrap_or_default();
    VOLUME_CONTROLS
        .iter()
        .find_map(|want| controls.iter().position(|s| named(s) == *want))
        .or((!controls.is_empty()).then_some(0))
        .map(|i| controls.into_iter().nth(i).unwrap())
}

/// The output's volume, or `None` if it hasn't a control for it
pub fn get_volume(output: &str) -> Result<Option<Volume>> {
    let mixer = mixer_for(output)?;
    let Some(control) = volume_control(&mixer) else {
        return Ok(None);
    };
    let scale = Scale::of(&control);
    let channel = alsa::mixer::SelemChannelId::mono();
    let level = if scale.linear() {
        scale.raw_level(control.get_playback_volume(channel)?)
    } else {
        scale.db_level(control.get_playback_vol_db(channel)?.0)
    };
    let muted = if control.has_playback_switch() {
        Some(control.get_playback_switch(channel)? == 0)
    } else {
        None
    };
    Ok(Some(Volume {
        level,
        muted,
        control: control.get_id().get_name()?.to_owned(),
    }))
}

/// Set the output's volume, from 0 to 1, and mute or unmute it, leaving whichever isn't
/// given as it is
pub fn set_volume(output: &str, level: Option<f64>, muted: Option<bool>) -> Result<Option<Volume>> {
    {
        let mixer = mixer_for(output)?;
        let Some(control) = volume_control(&mixer) else {
            return Ok(None);
        };
        if let Some(level) = level {
            let level = level.clamp(0.0, 1.0);
            let scale = Scale::of(&control);
            if scale.linear() {
                control.set_playback_volume_all(scale.raw_value(level))?;
            } else {
                control.set_playback_db_all(
                    alsa::mixer::MilliBel(scale.db_value(level)),
                    alsa::Round::Ceil,
                )?;
            }
        }
        if let Some(muted) = muted {
            if !control.has_playback_switch() {
                anyhow::bail!("This output can't be muted");
            }
            control.set_playback_switch_all(i32::from(!muted))?;
        }
    }
    get_volume(output)
}

/// What ALSA calls a gain that's silent
const MUTE_DB: i64 = -9_999_999;
/// Ranges up to this wide, in hundredths of a dB, are set evenly, as alsamixer does
const MAX_LINEAR_DB: i64 = 2400;

/// How a control's volume maps to a level from 0 to 1, the way alsamixer maps it. A wide
/// range in decibels is mapped so each step sounds about as big as the next, rather than
/// most of the slider being near silent.
#[derive(Debug, Clone, Copy)]
struct Scale {
    raw: (i64, i64),
    /// In hundredths of a dB
    db: (i64, i64),
}

impl Scale {
    fn of(control: &alsa::mixer::Selem) -> Self {
        let (min, max) = control.get_playback_db_range();
        Scale {
            raw: control.get_playback_volume_range(),
            db: (min.0, max.0),
        }
    }

    fn linear(&self) -> bool {
        self.db.1 - self.db.0 <= MAX_LINEAR_DB
    }

    fn raw_level(&self, value: i64) -> f64 {
        let (min, max) = self.raw;
        if max <= min {
            return 0.0;
        }
        ((value - min) as f64 / (max - min) as f64).clamp(0.0, 1.0)
    }

    fn raw_value(&self, level: f64) -> i64 {
        let (min, max) = self.raw;
        min + (level * (max - min) as f64).round() as i64
    }

    /// The level at the bottom of the range, which is 0 unless it can't go silent
    fn floor(&self) -> f64 {
        let (min, max) = self.db;
        if min == MUTE_DB {
            0.0
        } else {
            10f64.powf((min - max) as f64 / 6000.0)
        }
    }

    fn db_level(&self, db: i64) -> f64 {
        let floor = self.floor();
        let level = 10f64.powf((db - self.db.1) as f64 / 6000.0);
        ((level - floor) / (1.0 - floor)).clamp(0.0, 1.0)
    }

    fn db_value(&self, level: f64) -> i64 {
        let floor = self.floor();
        let level = level * (1.0 - floor) + floor;
        if level <= 0.0 {
            return self.db.0;
        }
        (6000.0 * level.log10()).round() as i64 + self.db.1
    }
}

/// A show's sound output. It's opened when the show's first sequence with audio plays,
/// and kept open until the show ends, so going from one sequence to the next doesn't
/// close the device and open it again, which left a gap, longer on Bluetooth speakers.
#[derive(Default)]
pub struct ShowAudio {
    /// The device it's open on, and the output
    output: Option<(Option<String>, Output)>,
}

impl ShowAudio {
    /// Starts playing `file_path` on `device_name`, or the system's own output, until the
    /// returned player's dropped. If it can't, it says why in the log, and the show goes
    /// on without sound.
    pub async fn play(&mut self, file_path: &str, device_name: Option<&str>) -> Option<Player> {
        let device = device_name.map(String::from);
        let open = self.output.as_ref().is_some_and(|(d, _)| *d == device);
        if !open {
            // Closes the old one first, as the device's been changed
            self.output = None;
            let opening = device.clone();
            match tokio::task::spawn_blocking(move || Output::open(opening.as_deref())).await {
                Ok(Ok(output)) => self.output = Some((device, output)),
                Ok(Err(e)) => tracing::error!("Couldn't open the audio output: {e:#}"),
                Err(e) => tracing::error!("Couldn't open the audio output: {e}"),
            }
        }
        let (_, output) = self.output.as_ref()?;
        match output.play(file_path) {
            Ok(player) => Some(player),
            Err(e) => {
                tracing::error!("Couldn't play {file_path}: {e:#}");
                None
            }
        }
    }
}

/// An open output. Its stream stays on a thread of its own, as a device's stream can't
/// always be moved between threads, until this is dropped.
struct Output {
    mixer: Mixer,
    _close: mpsc::Sender<()>,
}

impl Output {
    fn open(device_name: Option<&str>) -> Result<Self> {
        let device_name = device_name.map(String::from);
        let (ready, opened) = mpsc::channel();
        let (close, closing) = mpsc::channel::<()>();
        thread::spawn(move || {
            let stream = match open_stream(device_name.as_deref()) {
                Ok(stream) => stream,
                Err(e) => {
                    let _ = ready.send(Err(e));
                    return;
                }
            };
            let _ = ready.send(Ok(stream.mixer().clone()));
            // Until the show ends, when the sender's dropped
            let _ = closing.recv();
            tracing::info!("Closing the audio output");
        });
        let mixer = opened
            .recv()
            .map_err(|_| anyhow::anyhow!("The audio output stopped as it opened"))??;
        Ok(Self {
            mixer,
            _close: close,
        })
    }

    fn play(&self, file_path: &str) -> Result<Player> {
        tracing::info!("Starting audio playback of {file_path}");
        let file = BufReader::new(File::open(file_path)?);
        Ok(rodio::play(&self.mixer, file)?)
    }
}

fn open_stream(device_name: Option<&str>) -> Result<MixerDeviceSink> {
    let builder = if let Some(device_name) = device_name.filter(|d| *d != SYSTEM_DEFAULT) {
        tracing::info!("Opening the audio output {device_name}");
        let output = outputs()?
            .into_iter()
            .find(|o| o.name == device_name)
            .ok_or_else(|| anyhow::anyhow!("Audio device '{}' not found", device_name))?;
        DeviceSinkBuilder::from_device(output.device)?
    } else {
        tracing::info!("Opening the audio output <default>");
        DeviceSinkBuilder::from_default_device()?
    };
    let mut stream = builder.open_stream()?;
    stream.log_on_drop(false);
    Ok(stream)
}

#[cfg(test)]
mod tests {
    use super::{exposed_name, Scale, MUTE_DB};

    #[test]
    fn exposes_one_entry_per_card() {
        let description = "USB Audio, USB Audio Analog";

        assert_eq!(
            exposed_name("plughw:CARD=1,DEV=0", description),
            Some(("USB Audio".into(), Some(1)))
        );
        assert_eq!(exposed_name("hw:CARD=1,DEV=0", description), None);
        assert_eq!(exposed_name("plughw:CARD=1,DEV=3", description), None);
        assert_eq!(exposed_name("plughw:CARD=Audio,DEV=0", description), None);
    }

    #[test]
    fn exposes_virtual_devices_by_id() {
        assert_eq!(
            exposed_name("pipewire", "PipeWire Sound Server"),
            Some(("pipewire".into(), None))
        );
        assert_eq!(exposed_name("null", "Discard all samples"), None);
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 0.005
    }

    #[test]
    fn narrow_ranges_are_set_evenly() {
        // A Raspberry Pi's headphone jack: 0 to 255 over -10.24 to +4 dB
        let scale = Scale {
            raw: (0, 255),
            db: (-1024, 400),
        };
        assert!(scale.linear());
        assert_eq!(scale.raw_level(0), 0.0);
        assert_eq!(scale.raw_level(255), 1.0);
        assert!(close(scale.raw_level(128), 0.5));
        assert_eq!(scale.raw_value(0.5), 128);
        assert_eq!(scale.raw_value(1.0), 255);

        // Without decibels, it's the same
        assert!(Scale {
            raw: (0, 31),
            db: (0, 0)
        }
        .linear());
    }

    #[test]
    fn wide_ranges_are_set_as_alsamixer_sets_them() {
        // An HD Audio "Master": -65.25 to 0 dB
        let scale = Scale {
            raw: (0, 87),
            db: (-6525, 0),
        };
        assert!(!scale.linear());
        assert_eq!(scale.db_level(0), 1.0);
        assert!(close(scale.db_level(-6525), 0.0));
        // As alsamixer shows it: -18 dB is a little under half way, not three quarters
        assert!(close(scale.db_level(-1806), 0.455));
        for level in [0.0, 0.1, 0.5, 0.9, 1.0] {
            assert!(
                close(scale.db_level(scale.db_value(level)), level),
                "{level}"
            );
        }
        assert_eq!(scale.db_value(1.0), 0);
        assert_eq!(scale.db_value(0.0), -6525);
    }

    #[test]
    fn a_range_down_to_mute_reaches_zero() {
        let scale = Scale {
            raw: (0, 100),
            db: (MUTE_DB, 0),
        };
        assert_eq!(scale.db_level(MUTE_DB), 0.0);
        assert_eq!(scale.db_value(0.0), MUTE_DB);
        assert!(close(scale.db_level(scale.db_value(0.3)), 0.3));
    }
}
