use std::{sync::Arc, time::Duration};

use anyhow::{anyhow, bail, Context, Result};
use chrono::NaiveTime;
use ddp_rs::{connection::DDPConnection, protocol};
use ledplayr_layout::{ChannelMap, Controller, ControllerPlan, Layout};
use parking_lot::Mutex;
use tokio::{
    sync::mpsc::{self, Receiver, Sender},
    time::Instant,
};
use tokio_util::{sync::CancellationToken, task::TaskTracker};

use crate::{
    audio,
    db::{self, models::Sequence},
    fseq::parser::FSeq,
    models::{PlayerState, PlayerStatus},
    patterns,
    state::State,
    storage,
};

pub async fn controller(
    cancel: CancellationToken,
    mut player_ctrl: Receiver<PlayerState>,
    next_state: Sender<PlayerState>,
    auto_start: bool,
) {
    if auto_start {
        if let Err(e) = next_state.send(PlayerState::Schedule).await {
            tracing::error!("Could not auto start scheduler: {e}");
        }
    }

    loop {
        tokio::select! {
            _ = cancel.cancelled() => {
                return;
            },
            s = player_ctrl.recv() => {
                if let Some(s) = s {
                    if s != PlayerState::Stop {
                        if let Err(e) = next_state.send(PlayerState::Stop).await {
                            tracing::error!("Could not stop scheduler: {e}");
                        }
                    }
                    if let Err(e) = next_state.send(s).await {
                        tracing::error!("Could not start scheduler: {e}");
                    }
                }
            }
        }
    }
}

pub async fn start_scheduler(
    state: Arc<Mutex<State>>,
    cancel: CancellationToken,
    mut next_state: Receiver<PlayerState>,
) {
    loop {
        tokio::select! {
            _ = cancel.cancelled() => {
                return;
            },
            s = next_state.recv() => {
                let Some(s) = s else { continue };
                let status = match &s {
                    PlayerState::Schedule => PlayerStatus::Scheduler,
                    PlayerState::Playlist(_) => PlayerStatus::Playlist,
                    PlayerState::Sequence(_) => PlayerStatus::Sequence,
                    PlayerState::Test(_) => PlayerStatus::Testing,
                    // Nothing is running, so there's nothing to stop
                    PlayerState::Stop => continue,
                };

                tracing::info!("Player started: {status:?}");
                state.lock().player_status = status;
                if let Err(e) = run(&state, cancel.child_token(), &mut next_state, s).await {
                    tracing::error!("Player error: {e:#}");
                }
                state.lock().player_status = PlayerStatus::Stopped;
                tracing::info!("Player stopped");
            }
        }
    }
}

/// Do what `next` asks for until it finishes or is stopped
async fn run(
    state: &Arc<Mutex<State>>,
    cancel: CancellationToken,
    player_state: &mut Receiver<PlayerState>,
    next: PlayerState,
) -> Result<()> {
    let layout = storage::read_layout(&state.lock().cfg)?.context("There's no layout")?;
    let tracker = TaskTracker::new();
    let outputs = Outputs::start(layout, &tracker);
    tracker.close();

    let result = match next {
        PlayerState::Schedule => {
            run_schedules(state, &cancel, player_state, &outputs).await;
            Ok(())
        }
        PlayerState::Playlist(name) => {
            run_playlist(state, &cancel, player_state, &outputs, name).await
        }
        PlayerState::Sequence(name) => {
            run_sequence(state, &cancel, player_state, &outputs, name).await
        }
        PlayerState::Test(tests) => run_test(&cancel, player_state, &outputs, tests).await,
        PlayerState::Stop => Ok(()),
    };

    drop(outputs);
    tracker.wait().await;

    result
}

async fn run_schedules(
    state: &Arc<Mutex<State>>,
    cancel: &CancellationToken,
    player_state: &mut Receiver<PlayerState>,
    outputs: &Outputs,
) {
    let mut interval = tokio::time::interval(Duration::from_secs(10));
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            s = player_state.recv() => {
                if s == Some(PlayerState::Stop) {
                    break;
                }
            }
            _ = interval.tick() => {
                if let Err(e) = check_for_schedules(state, cancel, player_state, outputs).await {
                    tracing::error!("Error playing schedule: {e:#}");
                }
            }
        }
    }
}

async fn check_for_schedules(
    state: &Arc<Mutex<State>>,
    cancel: &CancellationToken,
    player_state: &mut Receiver<PlayerState>,
    outputs: &Outputs,
) -> Result<()> {
    tracing::debug!("Checking for schedules");

    let next = db::get_current_schedule(&mut state.lock().db_conn)?;
    let Some((schedule, playlist, sequences)) = next else {
        tracing::debug!("No upcoming schedule");
        return Ok(());
    };

    let end_time = NaiveTime::from_num_seconds_from_midnight_opt(schedule.end_time as u32, 0)
        .context("Cannot set end_time")?;
    let now = chrono::Local::now();
    let end_time = now
        .with_time(end_time)
        .single()
        .context("Cannot set end_time")?;
    let remaining = (end_time - now).to_std().unwrap_or_default();

    tracing::info!(
        "Starting playlist {}, ending at {}",
        playlist.name,
        end_time
    );
    let show = Show {
        sequences,
        repeat: playlist.repeat,
        loop_count: playlist.loop_count,
        end: Some(Instant::now() + remaining),
    };
    show.play(state, cancel, player_state, outputs).await
}

async fn run_playlist(
    state: &Arc<Mutex<State>>,
    cancel: &CancellationToken,
    player_state: &mut Receiver<PlayerState>,
    outputs: &Outputs,
    name: String,
) -> Result<()> {
    let (playlist, sequences) = db::get_playlist(&mut state.lock().db_conn, name.clone())?
        .with_context(|| format!("There's no playlist called '{name}'"))?;

    let show = Show {
        sequences: sequences
            .into_iter()
            .filter(|s| s.enabled)
            .map(|s| (s.play_once, s.sequence))
            .collect(),
        repeat: playlist.repeat,
        loop_count: playlist.loop_count,
        end: None,
    };
    show.play(state, cancel, player_state, outputs).await
}

async fn run_sequence(
    state: &Arc<Mutex<State>>,
    cancel: &CancellationToken,
    player_state: &mut Receiver<PlayerState>,
    outputs: &Outputs,
    name: String,
) -> Result<()> {
    let (sequence, _) = db::get_sequence(&mut state.lock().db_conn, name.clone())?
        .with_context(|| format!("There's no sequence called '{name}'"))?;

    let show = Show {
        sequences: vec![(true, sequence)],
        repeat: false,
        loop_count: 1,
        end: None,
    };
    show.play(state, cancel, player_state, outputs).await
}

struct Show {
    /// Whether to move on after playing each sequence once, and the sequence
    sequences: Vec<(bool, Sequence)>,
    repeat: bool,
    loop_count: i32,
    end: Option<Instant>,
}

impl Show {
    async fn play(
        &self,
        state: &Arc<Mutex<State>>,
        cancel: &CancellationToken,
        player_state: &mut Receiver<PlayerState>,
        outputs: &Outputs,
    ) -> Result<()> {
        if self.sequences.is_empty() {
            bail!("There are no sequences to play");
        }

        let mut loops = 0;
        while self.repeat || loops < self.loop_count {
            for (play_once, sequence) in &self.sequences {
                tracing::info!(
                    "Playlist loop: {loops}, sequence: {}{} - frames: {}@{}ms",
                    sequence.name,
                    if *play_once { "[once]" } else { "[repeat]" },
                    sequence.frames,
                    sequence.step_time,
                );
                let mut loaded = LoadedSequence::load(state, sequence, outputs)?;

                loop {
                    let finished = self.play_once(&mut loaded, cancel, player_state, outputs);
                    if !finished.await? {
                        return Ok(());
                    }
                    if *play_once {
                        break;
                    }
                }
            }
            loops += 1;
        }

        Ok(())
    }

    /// Play a sequence through, returning whether to carry on afterwards
    async fn play_once(
        &self,
        sequence: &mut LoadedSequence,
        cancel: &CancellationToken,
        player_state: &mut Receiver<PlayerState>,
        outputs: &Outputs,
    ) -> Result<bool> {
        // Stops the audio however this function returns
        let audio_cancel = cancel.child_token();
        let _stop_audio = audio_cancel.clone().drop_guard();
        if let Some((path, device)) = &sequence.audio {
            audio::play_audio(path, device.as_deref(), audio_cancel);
        }

        let mut interval = tokio::time::interval(sequence.step_time);
        let mut frame = 0;
        while frame < sequence.fseq.frame_count {
            tokio::select! {
                _ = cancel.cancelled() => return Ok(false),
                _ = wait_until(self.end) => return Ok(false),
                s = player_state.recv() => {
                    if s == Some(PlayerState::Stop) {
                        cancel.cancel();
                        return Ok(false);
                    }
                },
                _ = interval.tick() => {
                    let data = sequence
                        .fseq
                        .get_frame(frame)
                        .with_context(|| format!("Couldn't read frame {frame}"))?;
                    if let Some(data) = data {
                        outputs.send(&sequence.plans, &data).await?;
                    }
                    frame += 1;
                }
            }
        }

        // Show the last frame for as long as the others
        interval.tick().await;

        Ok(true)
    }
}

async fn wait_until(end: Option<Instant>) {
    match end {
        Some(end) => tokio::time::sleep_until(end).await,
        None => std::future::pending().await,
    }
}

struct LoadedSequence {
    fseq: FSeq,
    step_time: Duration,
    plans: Vec<ControllerPlan>,
    /// Path and output device
    audio: Option<(String, Option<String>)>,
}

impl LoadedSequence {
    fn load(state: &Arc<Mutex<State>>, sequence: &Sequence, outputs: &Outputs) -> Result<Self> {
        let mut state = state.lock();
        let name = &sequence.name;

        let fseq = storage::read_sequence_meta(&state.cfg, name)
            .with_context(|| format!("Couldn't read '{name}'"))?
            .with_context(|| format!("The file for '{name}' is missing"))?;
        if fseq.step_time_ms == 0 || fseq.frame_count == 0 {
            bail!("'{name}' is empty");
        }

        let map = match &sequence.channel_map_id {
            Some(id) => db::get_channel_map(&mut state.db_conn, id)?,
            None => outputs.layout.imported_channel_map.clone(),
        }
        .with_context(|| format!("There's nothing to say which models '{name}' is for"))?;
        if fseq.channel_count < map.channels_needed() {
            bail!(
                "'{name}' has {} channels, but needs {}",
                fseq.channel_count,
                map.channels_needed()
            );
        }

        let audio = sequence.audio_track.as_ref().map(|file| {
            let path = std::path::Path::new(&state.cfg.storage)
                .join(storage::StorageType::Media.to_string())
                .join(file);
            let device = state.cfg.audio.as_ref();
            (
                path.to_string_lossy().to_string(),
                device.and_then(|a| a.default_device.clone()),
            )
        });

        Ok(Self {
            step_time: Duration::from_millis(fseq.step_time_ms.into()),
            fseq,
            plans: outputs.plans(&map),
            audio,
        })
    }
}

/// Connections to every controller that's in use
struct Outputs {
    layout: Layout,
    senders: Vec<(Controller, Sender<Vec<u8>>)>,
}

impl Outputs {
    fn start(layout: Layout, tracker: &TaskTracker) -> Self {
        let mut senders = Vec::new();

        let controllers = layout.controllers.iter().filter(|c| c.enabled);
        for (port, controller) in (4048..).zip(controllers) {
            // One bad controller shouldn't stop the others
            match connect(controller, port) {
                Ok(conn) => {
                    let (tx, rx) = mpsc::channel(1);
                    tracker.spawn(sender(controller.name.clone(), conn, rx));
                    senders.push((controller.clone(), tx));
                }
                Err(e) => tracing::error!("Can't use controller '{}': {e:#}", controller.name),
            }
        }

        Self { layout, senders }
    }

    /// Work out what each controller needs from a sequence
    fn plans(&self, map: &ChannelMap) -> Vec<ControllerPlan> {
        self.senders
            .iter()
            .map(|(controller, _)| ControllerPlan::new(controller, &self.layout, map))
            .collect()
    }

    async fn send(&self, plans: &[ControllerPlan], frame: &[u8]) -> Result<()> {
        for ((controller, sender), plan) in self.senders.iter().zip(plans) {
            if plan.is_empty() {
                continue;
            }
            sender
                .send(plan.apply(frame))
                .await
                .with_context(|| format!("Controller '{}' stopped", controller.name))?;
        }
        Ok(())
    }
}

fn connect(controller: &Controller, port: u16) -> Result<DDPConnection> {
    let socket = std::net::UdpSocket::bind(("0.0.0.0", port)).context("Failed to open a port")?;
    DDPConnection::try_new(
        (controller.address, 4048),
        protocol::PixelConfig::default(),
        protocol::ID::Default,
        socket,
    )
    .map_err(|e| anyhow!("Failed to create DDP connection: {e}"))
}

async fn sender(name: String, mut conn: DDPConnection, mut frames: Receiver<Vec<u8>>) {
    tracing::info!("Started sender for controller: {name}");

    // Only report changes, as there can be 40 frames a second
    let mut failing = false;
    while let Some(data) = frames.recv().await {
        match conn.write(&data) {
            Ok(_) if failing => {
                tracing::info!("Controller '{name}' is reachable again");
                failing = false;
            }
            Err(e) if !failing => {
                tracing::error!("Couldn't send to controller '{name}': {e}");
                failing = true;
            }
            _ => {}
        }
    }

    tracing::info!("Stopped sender for controller: {name}");
}

/// Run test patterns on models, given by ID
async fn run_test(
    cancel: &CancellationToken,
    player_state: &mut Receiver<PlayerState>,
    outputs: &Outputs,
    tests: patterns::TestSpec,
) -> Result<()> {
    if tests.step_ms == 0 {
        bail!("Tests need a step time");
    }

    let mut models = Vec::new();
    let mut patterns = Vec::new();
    for (id, pattern) in &tests.tests {
        let model = outputs
            .layout
            .model(id)
            .with_context(|| format!("There's no model with the ID '{id}'"))?;
        if model.channels_per_node != 3 {
            bail!("'{}' can't be tested as it isn't RGB", model.name);
        }
        patterns.push((model.nodes.len(), pattern));
        models.push(model.clone());
    }

    // Leave controllers alone if nothing on them is being tested
    let mut plans = outputs.plans(&ChannelMap::packed(&models));
    for plan in &mut plans {
        if !plan.has_data() {
            *plan = ControllerPlan::default();
        }
    }

    let mut interval = tokio::time::interval(Duration::from_millis(tests.step_ms));
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

    let mut step = 0;
    loop {
        tokio::select! {
            _ = cancel.cancelled() => return Ok(()),
            s = player_state.recv() => {
                if s == Some(PlayerState::Stop) {
                    return Ok(());
                }
            }
            _ = interval.tick() => {
                let mut frame = Vec::new();
                for (nodes, pattern) in &patterns {
                    let mut data = pattern.as_vec(*nodes);
                    // A pattern that couldn't be made has no data
                    data.resize(nodes * 3, 0);
                    if pattern.moves() && *nodes > 0 {
                        data.rotate_right((step % nodes) * 3);
                    }
                    frame.append(&mut data);
                }
                outputs.send(&plans, &frame).await?;
                step += 1;
            }
        }
    }
}
