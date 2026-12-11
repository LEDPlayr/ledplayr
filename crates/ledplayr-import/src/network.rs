//! Appears on the network as an FPP player, so xLights can upload to it.
//!
//! See <https://github.com/FalconChristmas/fpp/blob/master/docs/ControlProtocol.txt>

use std::{
    io::BufRead,
    net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket},
    sync::{Arc, Mutex},
};

use anyhow::{Context, Result};
use axum::{
    body::{to_bytes, Body},
    extract::{ConnectInfo, DefaultBodyLimit, State},
    http::{header::CONTENT_TYPE, StatusCode},
    response::{IntoResponse, Response},
    Router,
};

use crate::collect::{Collector, Request, HOSTNAME};

const DISCOVERY_PORT: u16 = 32320;
const MULTICAST: Ipv4Addr = Ipv4Addr::new(239, 70, 80, 80);
const MAGIC: &[u8; 4] = b"FPPD";
const PING: u8 = 4;
const DISCOVER: u8 = 1;

/// Answer xLights until the user presses Enter
pub fn receive(collector: Collector, port: u16) -> Result<Collector> {
    std::thread::spawn(|| {
        if let Err(e) = answer_discovery() {
            println!("xLights won't find this computer by itself, so add it to FPP Connect by hand: {e:#}");
        }
    });

    let collector = Arc::new(Mutex::new(collector));
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;
    runtime.block_on(serve(collector.clone(), port))?;
    // Requests still being answered are dropped with the runtime
    drop(runtime);

    let collector = Arc::into_inner(collector).context("Still answering xLights")?;
    Ok(collector.into_inner().unwrap_or_else(|e| e.into_inner()))
}

async fn serve(collector: Arc<Mutex<Collector>>, port: u16) -> Result<()> {
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::UNSPECIFIED, port))
        .await
        .with_context(|| {
            format!(
                "Couldn't listen on port {port}. xLights only uploads to port 80, which \
                 usually needs root, or `sudo sysctl net.ipv4.ip_unprivileged_port_start=80`"
            )
        })?;

    let address = local_ip_towards(MULTICAST.into())
        .map(|ip| format!(" at {ip}"))
        .unwrap_or_default();
    println!("Pretending to be an FPP player called '{HOSTNAME}'{address}, on port {port}.");
    println!(
        "In xLights, open FPP Connect. If '{HOSTNAME}' isn't listed, add this computer's \
         address. Choose the sequences to send and upload them, along with the models and \
         outputs."
    );
    println!("Press Enter here when xLights has finished.\n");

    let (done, finished) = tokio::sync::oneshot::channel();
    std::thread::spawn(move || {
        let _ = std::io::stdin().lock().read_line(&mut String::new());
        let _ = done.send(());
    });

    let app = Router::new()
        .fallback(answer)
        .with_state(collector)
        .layer(DefaultBodyLimit::disable());
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(async {
        let _ = finished.await;
    })
    .await?;
    Ok(())
}

async fn answer(
    State(collector): State<Arc<Mutex<Collector>>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: axum::extract::Request,
) -> Response {
    let (parts, body) = request.into_parts();
    let body = match to_bytes(body, usize::MAX).await {
        Ok(body) => body,
        Err(e) => return (StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    };
    let method = parts.method.to_string();
    let uri = parts.uri.to_string();
    let headers = parts
        .headers
        .iter()
        .map(|(k, v)| (k.to_string(), String::from_utf8_lossy(v.as_bytes()).into()))
        .collect();
    let local_ip = local_ip_towards(peer.ip());

    let replied = tokio::task::spawn_blocking(move || {
        let request = Request {
            method: &method,
            uri: &uri,
            headers,
            body: &body,
        };
        let reply = collector
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .record(&request, local_ip);
        let size = match body.len() {
            0 => String::new(),
            n => format!(" ({n} bytes)"),
        };
        if let Ok(reply) = &reply {
            println!("  xLights: {method} {uri}{size} → {}", reply.status);
        }
        reply
    })
    .await;

    match replied {
        Ok(Ok(reply)) => Response::builder()
            .status(reply.status)
            .header(CONTENT_TYPE, reply.content_type)
            .body(Body::from(reply.body))
            .unwrap_or_default(),
        Ok(Err(e)) => {
            println!("  Couldn't keep what xLights sent: {e:#}");
            (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response()
        }
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}

/// The address this computer uses to reach another. Nothing is sent.
fn local_ip_towards(ip: IpAddr) -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((ip, DISCOVERY_PORT)).ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(ip) if !ip.is_unspecified() => Some(ip),
        _ => None,
    }
}

fn answer_discovery() -> Result<()> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, DISCOVERY_PORT))?;
    // xLights also asks every address it's been given, and broadcasts
    if let Err(e) = socket.join_multicast_v4(&MULTICAST, &Ipv4Addr::UNSPECIFIED) {
        println!(
            "xLights may not find this computer by itself, so add it to FPP Connect by hand: {e}"
        );
    }

    let mut buf = [0; 1500];
    loop {
        let (len, from) = socket.recv_from(&mut buf)?;
        if !is_discovery(&buf[..len]) {
            continue;
        }
        let Some(ip) = local_ip_towards(from.ip()) else {
            continue;
        };
        println!("  xLights at {} is looking for players", from.ip());
        socket.send_to(&ping(ip), from)?;
    }
}

fn is_discovery(packet: &[u8]) -> bool {
    // Magic, packet type, data length, ping version, then the ping's type
    packet.len() > 8 && &packet[..4] == MAGIC && packet[4] == PING && packet[8] == DISCOVER
}

/// A version 2 ping, as LEDPlayr sent when it pretended to be FPP, which worked
fn ping(ip: Ipv4Addr) -> Vec<u8> {
    let text = |value: &str, size: usize| {
        let mut field = vec![0; size];
        field[..value.len()].copy_from_slice(value.as_bytes());
        field
    };
    let mut body = vec![
        2, // ping version
        0, // a ping, not a discovery
        1, // FPP
    ];
    body.extend(1u16.to_be_bytes()); // major version
    body.extend(0u16.to_be_bytes()); // minor version
    body.push(2); // a player
    body.extend(ip.octets());
    body.extend(text(HOSTNAME, 65));
    body.extend(text("RSP", 41)); // version
    body.extend(text("LEDPlayr", 41)); // hardware
    body.extend(text("", 41)); // channel ranges

    let mut packet = MAGIC.to_vec();
    packet.push(PING);
    packet.extend((body.len() as u16).to_le_bytes());
    packet.extend(body);
    packet
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pings_look_like_the_ones_that_worked() {
        let packet = ping(Ipv4Addr::new(10, 0, 0, 2));
        assert_eq!(&packet[..7], b"FPPD\x04\xc8\x00");
        assert_eq!(packet.len(), 7 + 200);
        assert_eq!(&packet[15..19], [10, 0, 0, 2]);
        assert_eq!(&packet[19..19 + HOSTNAME.len()], HOSTNAME.as_bytes());
        assert!(!is_discovery(&packet));

        let mut discover = packet.clone();
        discover[8] = DISCOVER;
        assert!(is_discovery(&discover));
    }
}
