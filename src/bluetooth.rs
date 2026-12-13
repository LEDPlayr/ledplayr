use anyhow::Result;
use futures_util::{pin_mut, StreamExt};
use std::time::Duration;

use crate::models::BluetoothDevice;

pub async fn list_devices() -> Result<Vec<BluetoothDevice>> {
    let session = bluer::Session::new().await?;
    let adapter = session.default_adapter().await?;
    adapter.set_powered(true).await?;

    let discover = adapter.discover_devices().await?;
    pin_mut!(discover);

    let mut devices = Vec::new();

    let start_time = std::time::Instant::now();
    while let Some(evt) = discover.next().await {
        if start_time.elapsed() > Duration::from_secs(5) {
            break;
        }

        if let bluer::AdapterEvent::DeviceAdded(addr) = evt {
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
                device_type: None,
            });
        }
    }

    Ok(devices)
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
