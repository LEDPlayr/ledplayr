use anyhow::Result;
use futures_util::{pin_mut, Stream, StreamExt};
use std::time::Duration;

use crate::models::BluetoothDevice;

/// How long to look for devices
const LOOK_FOR: Duration = Duration::from_secs(5);

pub async fn list_devices() -> Result<Vec<BluetoothDevice>> {
    let session = bluer::Session::new().await?;
    let adapter = session.default_adapter().await?;
    adapter.set_powered(true).await?;

    // Looking stops when the stream is dropped, at the end of `gather`
    let events = gather(adapter.discover_devices().await?, LOOK_FOR).await;
    let mut found = Vec::new();
    for event in events {
        if let bluer::AdapterEvent::DeviceAdded(addr) = event {
            if !found.contains(&addr) {
                found.push(addr);
            }
        }
    }

    let mut devices = Vec::new();
    for addr in found {
        let device = adapter.device(addr)?;
        let name = device
            .name()
            .await?
            .unwrap_or_else(|| "Unknown".to_string());
        let connected = device.is_connected().await.unwrap_or(false);
        devices.push(BluetoothDevice {
            mac_address: addr.to_string(),
            name: Some(name),
            connected,
        });
    }

    Ok(devices)
}

/// Everything `stream` gives within `wait`, however long it would go on for
async fn gather<T>(stream: impl Stream<Item = T>, wait: Duration) -> Vec<T> {
    pin_mut!(stream);
    let mut items = Vec::new();
    let _ = tokio::time::timeout(wait, async {
        while let Some(item) = stream.next().await {
            items.push(item);
        }
    })
    .await;
    items
}

pub async fn connect(mac_address: &str) -> Result<()> {
    let addr: bluer::Address = mac_address.parse()?;
    let session = bluer::Session::new().await?;
    let adapter = session.default_adapter().await?;
    let device = adapter.device(addr)?;

    device.connect().await?;
    Ok(())
}

pub async fn disconnect(mac_address: &str) -> Result<()> {
    let addr: bluer::Address = mac_address.parse()?;
    let session = bluer::Session::new().await?;
    let adapter = session.default_adapter().await?;
    let device = adapter.device(addr)?;

    device.disconnect().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test(start_paused = true)]
    async fn stops_looking_when_the_time_is_up() {
        // A device at once, then another after the time's up, then nothing, forever
        let stream = futures_util::stream::unfold(0, |n| async move {
            match n {
                0 => Some((1, 1)),
                1 => {
                    tokio::time::sleep(Duration::from_secs(6)).await;
                    Some((2, 2))
                }
                _ => std::future::pending().await,
            }
        });
        let started = tokio::time::Instant::now();
        assert_eq!(gather(stream, LOOK_FOR).await, [1]);
        assert_eq!(started.elapsed(), LOOK_FOR);
    }

    #[tokio::test(start_paused = true)]
    async fn waits_the_whole_time_when_nothing_is_found() {
        let started = tokio::time::Instant::now();
        let found = gather(futures_util::stream::pending::<()>(), LOOK_FOR).await;
        assert!(found.is_empty());
        assert_eq!(started.elapsed(), LOOK_FOR);
    }
}
