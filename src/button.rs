//! Buttons, which tell LEDPlayr when they're pressed, through a receiver on a serial port or
//! over HTTP. The protocol is in docs/ButtonProtocol.md.

use std::{io, io::Read, sync::Arc, time::Duration};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tokio::{
    io::{AsyncBufRead, AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader},
    time::Instant,
};
use tokio_serial::SerialPortBuilderExt;
use tokio_util::{sync::CancellationToken, task::TaskTracker};
use utoipa::ToSchema;

use crate::{
    config::ReceiverConfig,
    db::{
        self,
        models::{Action, Button, PressKind},
    },
    models::PlayerState,
    state::State,
};

/// The protocol version understood
pub const VERSION: u32 = 1;
/// The longest line a receiver can send, without its line ending
pub const MAX_LINE: usize = 1024;
/// A press with the same `seq` as the button's last, this soon after it, is a resend
const RESEND_WINDOW: Duration = Duration::from_secs(10);
/// How long to wait before opening a receiver's port again
const REOPEN_AFTER: Duration = Duration::from_secs(5);
const KEY_LENGTH: usize = 22;
const BAUDRATE: u32 = 9600;

/// Where a message came from
#[derive(Debug, Clone, PartialEq)]
pub enum Source {
    /// The receiver with this name
    Receiver(String),
    Http,
}

/// A message from a button
#[derive(Debug, Deserialize)]
pub struct Message {
    pub v: u32,
    pub button: u16,
    pub key: String,
    #[serde(flatten)]
    pub body: Body,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Body {
    Press {
        #[serde(default)]
        kind: PressKind,
        seq: u16,
    },
    Status {
        battery: Option<f32>,
        #[serde(default)]
        error: String,
    },
}

/// The answer to a press
#[derive(Debug, Serialize, PartialEq, ToSchema)]
pub struct Ack {
    pub v: u32,
    pub button: u16,
    /// Always `ack`
    #[serde(rename = "type")]
    pub kind: String,
    pub seq: u16,
    /// Whether the press did something
    pub done: bool,
    /// `unknown` when the press was refused
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// What came of a message
#[derive(Debug, PartialEq)]
pub enum Outcome {
    /// A press, and its answer
    Ack(Ack),
    /// A status report, and whether it was taken
    Status { accepted: bool },
}

/// A message from a line, or why it can't be read
pub fn parse(line: &[u8]) -> Result<Message, String> {
    let message: Message = serde_json::from_slice(line).map_err(|e| e.to_string())?;
    if message.v != VERSION {
        return Err(format!(
            "it's version {}, and only {VERSION} is understood",
            message.v
        ));
    }
    if message.button == 0 {
        return Err("there's no button 0".into());
    }
    Ok(message)
}

/// A new key for a button: letters and digits, each as likely as the others
pub fn new_key() -> io::Result<String> {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    // The largest multiple of the alphabet's length that fits in a byte, so taking the
    // remainder doesn't favour any letter
    const LIMIT: u8 = (256 / ALPHABET.len() * ALPHABET.len()) as u8;
    let mut random = std::fs::File::open("/dev/urandom")?;
    let mut key = String::with_capacity(KEY_LENGTH);
    let mut bytes = [0u8; 32];
    while key.len() < KEY_LENGTH {
        random.read_exact(&mut bytes)?;
        key.extend(
            bytes
                .iter()
                .filter(|b| **b < LIMIT)
                .map(|b| ALPHABET[usize::from(*b) % ALPHABET.len()] as char)
                .take(KEY_LENGTH - key.len()),
        );
    }
    Ok(key)
}

/// Whether two keys are the same, taking as long whichever letters differ
fn keys_match(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |d, (x, y)| d | (x ^ y)) == 0
}

/// Whether a button's messages are taken from a source
fn heard_through(button: &Button, source: &Source) -> bool {
    match (&button.receiver, source) {
        (None, Source::Http) => true,
        (Some(receiver), Source::Receiver(name)) => receiver == name,
        _ => false,
    }
}

/// What the player should do for an action, if anything
fn player_state(action: Action, target: &str) -> Option<PlayerState> {
    match action {
        Action::NoAction => None,
        Action::Schedule => Some(PlayerState::Schedule),
        Action::Stop => Some(PlayerState::Stop),
        Action::Playlist if !target.is_empty() => Some(PlayerState::Playlist(target.into())),
        Action::Sequence if !target.is_empty() => Some(PlayerState::Sequence(target.into())),
        Action::Playlist | Action::Sequence => None,
    }
}

/// Tell the player, returning whether it was told
async fn run(state: &Arc<Mutex<State>>, next: PlayerState) -> bool {
    let ctrl = state.lock().player_ctrl.clone();
    match ctrl.send(next).await {
        Ok(()) => true,
        Err(e) => {
            tracing::error!("Couldn't tell the player about a button: {e}");
            false
        }
    }
}

/// Do what a message from a button says
pub async fn handle(state: &Arc<Mutex<State>>, source: &Source, message: Message) -> Outcome {
    let id = i32::from(message.button);
    let now = chrono::Utc::now().timestamp();
    let refused = |what: &str| {
        tracing::warn!(
            "Refused a {what} from button {id} through {}: it's not a button there, or its key is wrong",
            describe(source)
        );
    };

    let next = {
        let mut state = state.lock();
        let button = match db::get_button(&mut state.db_conn, id) {
            Ok(button) => button,
            Err(e) => {
                tracing::error!("Couldn't read button {id}: {e}");
                None
            }
        };
        let button =
            button.filter(|b| keys_match(&b.key, &message.key) && heard_through(b, source));

        match (button, message.body) {
            (None, Body::Status { .. }) => {
                refused("status report");
                return Outcome::Status { accepted: false };
            }
            (None, Body::Press { seq, .. }) => {
                refused("press");
                return Outcome::Ack(ack(message.button, seq, false, Some("unknown")));
            }
            (Some(_), Body::Status { battery, error }) => {
                let battery = battery
                    .filter(|b| b.is_finite())
                    .map(|b| b.clamp(0.0, 100.0));
                if let Err(e) = db::set_button_status(&mut state.db_conn, id, battery, &error, now)
                {
                    tracing::error!("Couldn't keep button {id}'s status: {e}");
                }
                return Outcome::Status { accepted: true };
            }
            (Some(button), Body::Press { kind, seq }) => {
                let resent = matches!(
                    state.buttons.presses.get(&id),
                    Some((last, at)) if *last == seq && at.elapsed() < RESEND_WINDOW
                );
                if !resent {
                    state.buttons.presses.insert(id, (seq, Instant::now()));
                }
                if let Err(e) = db::button_heard(&mut state.db_conn, id, !resent, now) {
                    tracing::error!("Couldn't note that button {id} was heard: {e}");
                }
                let (action, target) = button.action(kind);
                let next = if resent {
                    None
                } else {
                    player_state(action, target)
                };
                tracing::info!(
                    "Button {id} {} {kind:?} press{}",
                    if resent { "resent a" } else { "had a" },
                    match &next {
                        Some(next) => format!(": {next:?}"),
                        None => String::new(),
                    }
                );
                (seq, next)
            }
        }
    };

    let (seq, next) = next;
    let done = match next {
        Some(next) => run(state, next).await,
        None => false,
    };
    Outcome::Ack(ack(message.button, seq, done, None))
}

fn ack(button: u16, seq: u16, done: bool, error: Option<&str>) -> Ack {
    Ack {
        v: VERSION,
        button,
        kind: "ack".into(),
        seq,
        done,
        error: error.map(Into::into),
    }
}

fn describe(source: &Source) -> String {
    match source {
        Source::Receiver(name) => format!("receiver {name}"),
        Source::Http => "HTTP".into(),
    }
}

/// Press a button from the UI, to try what it does. Returns whether it did something, or
/// `None` if there's no such button.
pub async fn try_press(state: &Arc<Mutex<State>>, id: i32, kind: PressKind) -> Option<bool> {
    let next = {
        let mut state = state.lock();
        let button = db::get_button(&mut state.db_conn, id).ok().flatten()?;
        let (action, target) = button.action(kind);
        player_state(action, target)
    };
    Some(match next {
        Some(next) => run(state, next).await,
        None => false,
    })
}

/// A line from a receiver
#[derive(Debug, PartialEq)]
enum Line {
    Text(Vec<u8>),
    /// Longer than `MAX_LINE`, so skipped
    TooLong,
    /// The port closed
    End,
}

/// The next line, without its line ending, never keeping more than `MAX_LINE` of it
async fn read_line<R: AsyncBufRead + Unpin>(reader: &mut R) -> io::Result<Line> {
    // Room for a `\r` before the `\n`
    let limit = MAX_LINE + 1;
    let mut line = Vec::new();
    let mut too_long = false;
    loop {
        let buffer = reader.fill_buf().await?;
        if buffer.is_empty() {
            return Ok(Line::End);
        }
        let (part, ends) = match buffer.iter().position(|b| *b == b'\n') {
            Some(n) => (&buffer[..n], Some(n + 1)),
            None => (buffer, None),
        };
        if !too_long {
            line.extend_from_slice(part);
            if line.len() > limit {
                too_long = true;
                line = Vec::new();
            }
        }
        let used = ends.unwrap_or(buffer.len());
        reader.consume(used);
        if ends.is_some() {
            if too_long {
                return Ok(Line::TooLong);
            }
            if line.last() == Some(&b'\r') {
                line.pop();
            }
            return Ok(if line.len() > MAX_LINE {
                Line::TooLong
            } else {
                Line::Text(line)
            });
        }
    }
}

/// Read messages from a receiver, and write back the answers, until it's cancelled (`Ok`)
/// or the receiver goes (`Err`). Lines that can't be read are logged and skipped.
pub async fn serve<S: AsyncRead + AsyncWrite + Unpin>(
    stream: S,
    name: &str,
    state: &Arc<Mutex<State>>,
    cancel: &CancellationToken,
) -> io::Result<()> {
    let source = Source::Receiver(name.into());
    let (read, mut write) = tokio::io::split(stream);
    let mut read = BufReader::new(read);
    loop {
        let line = tokio::select! {
            _ = cancel.cancelled() => return Ok(()),
            line = read_line(&mut read) => line?,
        };
        let line = match line {
            Line::Text(line) if line.iter().all(u8::is_ascii_whitespace) => continue,
            Line::Text(line) => line,
            Line::TooLong => {
                tracing::warn!("Skipped a line from receiver {name}: it's over {MAX_LINE} bytes");
                continue;
            }
            Line::End => {
                return Err(io::Error::new(
                    io::ErrorKind::UnexpectedEof,
                    "the port closed",
                ))
            }
        };
        let message = match parse(&line) {
            Ok(message) => message,
            Err(e) => {
                tracing::warn!("Skipped a line from receiver {name}: {e}");
                continue;
            }
        };
        if let Outcome::Ack(ack) = handle(state, &source, message).await {
            let mut answer = serde_json::to_vec(&ack).map_err(io::Error::other)?;
            answer.push(b'\n');
            write.write_all(&answer).await?;
            write.flush().await?;
        }
    }
}

/// Listen to every receiver in the config until LEDPlayr stops
pub async fn listen(state: Arc<Mutex<State>>, cancel: CancellationToken) {
    let (receivers, old) = {
        let state = state.lock();
        (
            state.cfg.receivers.clone().unwrap_or_default(),
            state.cfg.buttons.is_some(),
        )
    };
    if old {
        tracing::warn!(
            "[[buttons]] in the config isn't used any more. Buttons are heard through [[receivers]]: see docs/ButtonProtocol.md"
        );
    }

    let tracker = TaskTracker::new();
    for receiver in receivers {
        tracker.spawn(watch(state.clone(), cancel.clone(), receiver));
    }
    tracker.close();
    tracker.wait().await;
}

/// Listen to a receiver, opening its port again whenever it goes
async fn watch(state: Arc<Mutex<State>>, cancel: CancellationToken, receiver: ReceiverConfig) {
    let ReceiverConfig {
        name,
        device,
        baudrate,
    } = receiver;
    let mut failing = false;
    loop {
        match tokio_serial::new(&device, baudrate.unwrap_or(BAUDRATE)).open_native_async() {
            Ok(port) => {
                failing = false;
                tracing::info!("Listening for buttons on receiver {name}, at {device}");
                set_open(&state, &name, true);
                let result = serve(port, &name, &state, &cancel).await;
                set_open(&state, &name, false);
                match result {
                    Ok(()) => return,
                    Err(e) => tracing::warn!(
                        "Receiver {name} stopped ({e}). Trying again every few seconds."
                    ),
                }
            }
            Err(e) if !failing => {
                failing = true;
                tracing::warn!(
                    "Couldn't open receiver {name} at {device} ({e}). Trying again every few seconds."
                );
            }
            Err(_) => {}
        }
        tokio::select! {
            _ = cancel.cancelled() => return,
            _ = tokio::time::sleep(REOPEN_AFTER) => {}
        }
    }
}

/// Note whether a receiver's port is open
fn set_open(state: &Arc<Mutex<State>>, name: &str, open: bool) {
    let receivers = &mut state.lock().buttons.open;
    if open {
        receivers.insert(name.into());
    } else {
        receivers.remove(name);
    }
}

#[cfg(test)]
mod tests {
    use diesel::{Connection, SqliteConnection};
    use tokio::{
        io::{duplex, AsyncBufReadExt, AsyncWriteExt, BufReader},
        sync::mpsc,
    };

    use super::*;
    use crate::{config::Config, db::models::ButtonSettings, models::PlayerStatus};

    fn state() -> (Arc<Mutex<State>>, mpsc::Receiver<PlayerState>) {
        let mut db_conn = SqliteConnection::establish(":memory:").unwrap();
        db::run_migrations(&mut db_conn).unwrap();
        let (player_ctrl, player) = mpsc::channel(10);
        let cfg = Config {
            database_url: ":memory:".into(),
            storage: String::new(),
            web: None,
            log: None,
            scheduler: None,
            receivers: None,
            buttons: None,
            bluetooth: None,
            audio: None,
        };
        let state = State {
            cfg,
            db_conn,
            player_ctrl,
            player_status: PlayerStatus::Stopped,
            playing: None,
            unreachable: Default::default(),
            buttons: Default::default(),
        };
        (Arc::new(Mutex::new(state)), player)
    }

    /// Adds a button whose short press plays the playlist "Carols"
    fn add(state: &Arc<Mutex<State>>, receiver: Option<&str>) -> Button {
        let settings = ButtonSettings {
            name: "Gate".into(),
            receiver: receiver.map(Into::into),
            short_action: Action::Playlist,
            short_target: "Carols".into(),
            double_action: Action::NoAction,
            double_target: String::new(),
            long_action: Action::Stop,
            long_target: String::new(),
        };
        db::add_button(&mut state.lock().db_conn, &settings, &new_key().unwrap()).unwrap()
    }

    fn press(button: &Button, kind: &str, seq: u16) -> String {
        format!(
            r#"{{"v":1,"button":{},"key":"{}","type":"press","kind":"{kind}","seq":{seq}}}"#,
            button.id, button.key
        )
    }

    #[test]
    fn messages_are_read() {
        let m = parse(br#"{"v":1,"button":3,"key":"k","type":"press","seq":17}"#).unwrap();
        assert_eq!(
            m.body,
            Body::Press {
                kind: PressKind::Short,
                seq: 17
            }
        );
        let m = parse(br#"{"v":1,"button":3,"key":"k","type":"status","battery":87,"extra":true}"#)
            .unwrap();
        assert_eq!(
            m.body,
            Body::Status {
                battery: Some(87.0),
                error: String::new()
            }
        );

        for bad in [
            &br#"{"v":2,"button":3,"key":"k","type":"press","seq":1}"#[..],
            br#"{"v":1,"button":0,"key":"k","type":"press","seq":1}"#,
            br#"{"v":1,"button":3,"key":"k","type":"press"}"#,
            br#"{"v":1,"button":3,"key":"k","type":"ack","seq":1}"#,
            br#"{"v":1,"button":70000,"key":"k","type":"press","seq":1}"#,
            br#"{"v":1,"button":3,"key":"k","type":"press","kind":"triple","seq":1}"#,
            b"not json",
        ] {
            assert!(parse(bad).is_err(), "{}", String::from_utf8_lossy(bad));
        }
    }

    #[test]
    fn keys_are_letters_and_digits() {
        let a = new_key().unwrap();
        assert_eq!(a.len(), KEY_LENGTH);
        assert!(a.bytes().all(|b| b.is_ascii_alphanumeric()));
        assert_ne!(a, new_key().unwrap());
        assert!(keys_match(&a, &a.clone()));
        assert!(!keys_match(&a, &new_key().unwrap()));
        assert!(!keys_match(&a, &a[1..]));
    }

    #[tokio::test]
    async fn lines_are_limited() {
        let long = "x".repeat(MAX_LINE + 1);
        let input = format!("one\r\n{long}\ntwo\n{}\nthree", "y".repeat(MAX_LINE));
        let mut reader = BufReader::with_capacity(16, input.as_bytes());
        assert_eq!(
            read_line(&mut reader).await.unwrap(),
            Line::Text(b"one".to_vec())
        );
        assert_eq!(read_line(&mut reader).await.unwrap(), Line::TooLong);
        assert_eq!(
            read_line(&mut reader).await.unwrap(),
            Line::Text(b"two".to_vec())
        );
        assert!(
            matches!(read_line(&mut reader).await.unwrap(), Line::Text(l) if l.len() == MAX_LINE)
        );
        // A line the port closes in the middle of is lost
        assert_eq!(read_line(&mut reader).await.unwrap(), Line::End);
    }

    #[tokio::test]
    async fn a_receiver_passes_on_presses() {
        let (state, mut player) = state();
        let gate = add(&state, Some("Garden"));
        let other = add(&state, Some("Porch"));
        let wifi = add(&state, None);

        let (ours, theirs) = duplex(4096);
        let cancel = CancellationToken::new();
        let served = tokio::spawn({
            let (state, cancel) = (state.clone(), cancel.clone());
            async move { serve(theirs, "Garden", &state, &cancel).await }
        });
        let (read, mut write) = tokio::io::split(ours);
        let mut answers = BufReader::new(read).lines();
        let mut send = async |line: &str| {
            write
                .write_all(format!("{line}\n").as_bytes())
                .await
                .unwrap();
        };

        // A press plays its playlist
        send(&press(&gate, "short", 7)).await;
        let ack = answers.next_line().await.unwrap().unwrap();
        assert_eq!(
            ack,
            format!(
                r#"{{"v":1,"button":{},"type":"ack","seq":7,"done":true}}"#,
                gate.id
            )
        );
        assert_eq!(
            player.try_recv().unwrap(),
            PlayerState::Playlist("Carols".into())
        );

        // Sent again, it's answered but not done again
        send(&press(&gate, "short", 7)).await;
        assert!(answers
            .next_line()
            .await
            .unwrap()
            .unwrap()
            .contains(r#""done":false"#));
        assert!(player.try_recv().is_err());

        // Lines that can't be read are skipped, and the next is still read
        send("not json").await;
        send(&"z".repeat(MAX_LINE * 3)).await;
        send("").await;
        send(&press(&gate, "long", 8)).await;
        assert!(answers
            .next_line()
            .await
            .unwrap()
            .unwrap()
            .contains(r#""seq":8,"done":true"#));
        assert_eq!(player.try_recv().unwrap(), PlayerState::Stop);

        // A double press has nothing to do
        send(&press(&gate, "double", 9)).await;
        assert!(answers
            .next_line()
            .await
            .unwrap()
            .unwrap()
            .contains(r#""seq":9,"done":false}"#));

        // The wrong key, a button on another receiver, and one on HTTP are all refused
        let mut wrong = press(&gate, "short", 10);
        wrong = wrong.replace(&gate.key, &new_key().unwrap());
        for refused in [wrong, press(&other, "short", 1), press(&wifi, "short", 1)] {
            send(&refused).await;
            let ack = answers.next_line().await.unwrap().unwrap();
            assert!(ack.ends_with(r#""done":false,"error":"unknown"}"#), "{ack}");
        }
        assert!(player.try_recv().is_err());

        // A status report isn't answered, and is kept
        send(&format!(
            r#"{{"v":1,"button":{},"key":"{}","type":"status","battery":130,"error":"Low"}}"#,
            gate.id, gate.key
        ))
        .await;
        send(&press(&gate, "short", 11)).await;
        assert!(answers
            .next_line()
            .await
            .unwrap()
            .unwrap()
            .contains(r#""seq":11"#));
        let kept = db::get_button(&mut state.lock().db_conn, gate.id)
            .unwrap()
            .unwrap();
        assert_eq!((kept.battery, kept.error.as_str()), (Some(100.0), "Low"));
        assert!(kept.last_heard.is_some() && kept.last_pressed.is_some());

        // The port closing stops it with an error, so it's opened again
        drop(write);
        drop(answers);
        assert!(served.await.unwrap().is_err());
    }

    #[tokio::test]
    async fn http_buttons_are_only_heard_over_http() {
        let (state, mut player) = state();
        let wifi = add(&state, None);
        let garden = add(&state, Some("Garden"));
        let status = |b: &Button| {
            parse(
                format!(
                    r#"{{"v":1,"button":{},"key":"{}","type":"status"}}"#,
                    b.id, b.key
                )
                .as_bytes(),
            )
            .unwrap()
        };

        let heard = handle(&state, &Source::Http, status(&wifi)).await;
        assert_eq!(heard, Outcome::Status { accepted: true });
        let heard = handle(&state, &Source::Http, status(&garden)).await;
        assert_eq!(heard, Outcome::Status { accepted: false });

        let ack = handle(
            &state,
            &Source::Http,
            parse(press(&wifi, "short", 0).as_bytes()).unwrap(),
        )
        .await;
        assert!(matches!(ack, Outcome::Ack(Ack { done: true, .. })));
        assert_eq!(
            player.try_recv().unwrap(),
            PlayerState::Playlist("Carols".into())
        );
    }

    #[tokio::test]
    async fn presses_can_be_tried() {
        let (state, mut player) = state();
        let gate = add(&state, Some("Garden"));
        assert_eq!(
            try_press(&state, gate.id, PressKind::Long).await,
            Some(true)
        );
        assert_eq!(player.try_recv().unwrap(), PlayerState::Stop);
        assert_eq!(
            try_press(&state, gate.id, PressKind::Double).await,
            Some(false)
        );
        assert_eq!(try_press(&state, 999, PressKind::Short).await, None);
    }

    #[test]
    fn ids_fill_gaps() {
        let (state, _) = state();
        let ids: Vec<i32> = (0..3).map(|_| add(&state, None).id).collect();
        assert_eq!(ids, [1, 2, 3]);
        db::del_button(&mut state.lock().db_conn, 2).unwrap();
        assert_eq!(add(&state, None).id, 2);
        assert_eq!(add(&state, None).id, 4);
    }
}
