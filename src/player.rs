use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
    time::Duration,
};

use anyhow::{anyhow, bail, Context, Result};
use ddp_rs::{connection::DDPConnection, protocol};
use ledplayr_layout::{ChannelMap, Controller, ControllerPlan, GroupMember, Layout, Model};
use tokio::{
    sync::mpsc::{self, Receiver, Sender},
    time::Instant,
};
use tokio_util::{sync::CancellationToken, task::TaskTracker};

use crate::{
    audio::ShowAudio,
    db::{
        self,
        models::{Playlist, Plays, Sequence, SequencePlus},
    },
    fseq::parser::FSeq,
    models::{PlayerState, PlayerStatus},
    patterns,
    schedule::{self, Showing},
    state::{Playing, State, Unreachable},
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
    state: Arc<State>,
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
                state.player.lock().status = status;
                if let Err(e) = run(&state, cancel.child_token(), &mut next_state, s).await {
                    tracing::error!("Player error: {e:#}");
                }
                state.player.lock().status = PlayerStatus::Stopped;
                tracing::info!("Player stopped");
            }
        }
    }
}

/// Do what `next` asks for until it finishes or is stopped
async fn run(
    state: &Arc<State>,
    cancel: CancellationToken,
    player_state: &mut Receiver<PlayerState>,
    next: PlayerState,
) -> Result<()> {
    let layout = storage::read_layout(&state.cfg)?.context("There's no layout")?;
    let tracker = TaskTracker::new();
    let outputs = Outputs::start(state, layout, &tracker);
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
    state: &Arc<State>,
    cancel: &CancellationToken,
    player_state: &mut Receiver<PlayerState>,
    outputs: &Outputs,
) {
    let mut interval = tokio::time::interval(Duration::from_secs(10));
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    // The showing last started, so it isn't started again when its playlist ends
    let mut played: Option<Showing> = None;

    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            s = player_state.recv() => {
                if s == Some(PlayerState::Stop) {
                    break;
                }
            }
            _ = interval.tick() => {
                if let Err(e) = check_for_schedules(state, cancel, player_state, outputs, &mut played).await {
                    tracing::error!("Error playing schedule: {e:#}");
                }
            }
        }
    }
}

async fn check_for_schedules(
    state: &Arc<State>,
    cancel: &CancellationToken,
    player_state: &mut Receiver<PlayerState>,
    outputs: &Outputs,
    played: &mut Option<Showing>,
) -> Result<()> {
    tracing::debug!("Checking for schedules");

    let now = chrono::Local::now();
    let schedules = db::get_schedules(&mut state.db.lock())?;
    let Some(showing) = schedule::to_start(&schedules, now.naive_local(), played.as_ref()) else {
        tracing::debug!("No schedule to start");
        return Ok(());
    };
    // Once started, a showing isn't started again, even if it fails part way
    *played = Some(showing.clone());

    let (playlist, sequences) = db::get_playlist_by_id(&mut state.db.lock(), showing.playlist_id)?
        .with_context(|| format!("The schedule {} has no playlist", showing.schedule))?;
    let end_time = now
        .with_time(showing.end.time())
        .single()
        .context("Cannot set end_time")?;
    let remaining = (end_time - now).to_std().unwrap_or_default();

    tracing::info!(
        "Starting the schedule {}: playlist {}, ending at {}",
        showing.schedule,
        playlist.name,
        end_time
    );
    let show = Show::of_playlist(
        playlist,
        sequences,
        Some(Instant::now() + remaining),
        Some(end_time),
    );
    show.play(state, cancel, player_state, outputs).await
}

async fn run_playlist(
    state: &Arc<State>,
    cancel: &CancellationToken,
    player_state: &mut Receiver<PlayerState>,
    outputs: &Outputs,
    name: String,
) -> Result<()> {
    let (playlist, sequences) = db::get_playlist(&mut state.db.lock(), &name)?
        .with_context(|| format!("There's no playlist called '{name}'"))?;
    let show = Show::of_playlist(playlist, sequences, None, None);
    show.play(state, cancel, player_state, outputs).await
}

async fn run_sequence(
    state: &Arc<State>,
    cancel: &CancellationToken,
    player_state: &mut Receiver<PlayerState>,
    outputs: &Outputs,
    name: String,
) -> Result<()> {
    let (sequence, _) = db::get_sequence(&mut state.db.lock(), &name)?
        .with_context(|| format!("There's no sequence called '{name}'"))?;

    let show = Show {
        playlist: None,
        sequences: vec![(Some(1), sequence)],
        repeat: false,
        loop_count: 1,
        end: None,
        until: None,
    };
    show.play(state, cancel, player_state, outputs).await
}

struct Show {
    /// The playlist it's from, if any
    playlist: Option<String>,
    /// How many times each sequence plays before the next, and the sequence
    sequences: Vec<(Plays, Sequence)>,
    repeat: bool,
    loop_count: i32,
    end: Option<Instant>,
    /// When the schedule it's for ends, to say so
    until: Option<chrono::DateTime<chrono::Local>>,
}

impl Show {
    /// A playlist's enabled entries, until `end`, if it's scheduled
    fn of_playlist(
        playlist: Playlist,
        sequences: Vec<SequencePlus>,
        end: Option<Instant>,
        until: Option<chrono::DateTime<chrono::Local>>,
    ) -> Self {
        Show {
            playlist: Some(playlist.name),
            sequences: sequences
                .into_iter()
                .filter(|s| s.enabled)
                .map(|s| (db::models::plays(s.play_once, s.times), s.sequence))
                .collect(),
            repeat: playlist.repeat,
            loop_count: playlist.loop_count,
            end,
            until,
        }
    }

    async fn play(
        &self,
        state: &Arc<State>,
        cancel: &CancellationToken,
        player_state: &mut Receiver<PlayerState>,
        outputs: &Outputs,
    ) -> Result<()> {
        let result = self.play_all(state, cancel, player_state, outputs).await;
        state.player.lock().playing = None;
        result
    }

    /// Say what's playing, for the home page
    fn report(
        &self,
        state: &Arc<State>,
        sequence: &LoadedSequence,
        index: usize,
        played: u32,
        loops: i32,
    ) {
        let (_, playing) = &self.sequences[index];
        let next = next_index(
            &self.sequences,
            index,
            played,
            loops,
            self.repeat,
            self.loop_count,
        )
        .map(|n| &self.sequences[n].1);
        state.player.lock().playing = Some(Playing {
            playlist: self.playlist.clone(),
            sequence: playing.name.clone(),
            next_sequence: next.map(|s| s.name.clone()),
            started: Instant::now(),
            frame_count: sequence.fseq.frame_count,
            step_time: sequence.step_time,
            loop_number: loops as u32 + 1,
            loop_count: (!self.repeat).then_some(self.loop_count.max(0) as u32),
            until: self.until,
        });
    }

    async fn play_all(
        &self,
        state: &Arc<State>,
        cancel: &CancellationToken,
        player_state: &mut Receiver<PlayerState>,
        outputs: &Outputs,
    ) -> Result<()> {
        if self.sequences.is_empty() {
            bail!("There are no sequences to play");
        }

        // Open for the whole show, so there's no gap in the sound between sequences
        let mut sound = ShowAudio::default();
        let mut loops = 0;
        while self.repeat || loops < self.loop_count {
            for (index, (plays, sequence)) in self.sequences.iter().enumerate() {
                tracing::info!(
                    "Playlist loop: {loops}, sequence: {}{} - frames: {}@{}ms",
                    sequence.name,
                    match plays {
                        Some(1) => "[once]".to_string(),
                        Some(n) => format!("[{n} times]"),
                        None => "[repeat]".to_string(),
                    },
                    sequence.frames,
                    sequence.step_time,
                );
                let mut loaded = LoadedSequence::load(state, sequence, outputs)?;

                let mut played = 0;
                loop {
                    self.report(state, &loaded, index, played, loops);
                    let finished =
                        self.play_once(&mut loaded, &mut sound, cancel, player_state, outputs);
                    if !finished.await? {
                        return Ok(());
                    }
                    played += 1;
                    if plays.is_some_and(|n| played >= n) {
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
        sound: &mut ShowAudio,
        cancel: &CancellationToken,
        player_state: &mut Receiver<PlayerState>,
        outputs: &Outputs,
    ) -> Result<bool> {
        // Started before the lights, so they're in time, and stopped however this returns
        let _audio = match &sequence.audio {
            Some((path, device)) => sound.play(path, device.as_deref()).await,
            None => None,
        };

        let mut interval = tokio::time::interval(sequence.step_time);
        let mut frame = 0;
        let mut last: Option<Instant> = None;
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
                    // A frame that's late shows something's holding the player up
                    let now = Instant::now();
                    if let Some(gap) = last.map(|last| now - last) {
                        if gap.abs_diff(sequence.step_time) > LATE {
                            tracing::debug!(
                                "Frame {frame} came {gap:?} after the last, not {:?}",
                                sequence.step_time
                            );
                        }
                    }
                    last = Some(now);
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

/// How far a frame can be from its time before it's logged as late
const LATE: Duration = Duration::from_millis(2);

/// Which of a show's sequences plays after the one at `index`, which has played `played`
/// times before this, on the show's `loops`th time round, if any. Each says how many times
/// it plays before moving on.
fn next_index<T>(
    sequences: &[(Plays, T)],
    index: usize,
    played: u32,
    loops: i32,
    repeat: bool,
    loop_count: i32,
) -> Option<usize> {
    let (plays, _) = sequences.get(index)?;
    if plays.is_none_or(|n| played + 1 < n) {
        // It plays again, until the schedule ends or it's stopped, or it's played enough
        Some(index)
    } else if index + 1 < sequences.len() {
        Some(index + 1)
    } else if repeat || loops + 1 < loop_count {
        Some(0)
    } else {
        None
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
    fn load(state: &Arc<State>, sequence: &Sequence, outputs: &Outputs) -> Result<Self> {
        let name = &sequence.name;

        let fseq = storage::read_sequence(&state.cfg, name)
            .with_context(|| format!("Couldn't read '{name}'"))?
            .with_context(|| format!("The file for '{name}' is missing"))?;
        fseq.check_supported()
            .with_context(|| format!("Can't play '{name}'"))?;

        let map = match &sequence.channel_map_id {
            Some(id) => db::get_channel_map(&mut state.db.lock(), id)?,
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

        let audio = match &sequence.audio_track {
            Some(file) => {
                let path = storage::file_path(&state.cfg, file, storage::StorageType::Media)?;
                let device = db::get_setting(&mut state.db.lock(), db::AUDIO_DEVICE)?;
                Some((path.to_string_lossy().to_string(), device))
            }
            None => None,
        };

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
    fn start(state: &Arc<State>, layout: Layout, tracker: &TaskTracker) -> Self {
        let mut senders = Vec::new();

        let controllers = layout.controllers.iter().filter(|c| c.enabled);
        for (port, controller) in (4048..).zip(controllers) {
            // One bad controller shouldn't stop the others
            match connect(controller, port) {
                Ok(conn) => {
                    let (tx, rx) = mpsc::channel(1);
                    tracker.spawn(sender(state.clone(), controller.clone(), conn, rx));
                    senders.push((controller.clone(), tx));
                }
                Err(e) => {
                    tracing::error!("Can't use controller '{}': {e:#}", controller.name);
                    report_unreachable(state, controller, Some(format!("{e:#}")));
                }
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

/// Says whether a controller can be sent to, for the home page. `None` when it can.
fn report_unreachable(state: &Arc<State>, controller: &Controller, error: Option<String>) {
    let unreachable = &mut state.player.lock().unreachable;
    match error {
        Some(error) => {
            unreachable.insert(
                controller.id.clone(),
                Unreachable {
                    since: chrono::Local::now(),
                    error,
                },
            );
        }
        None => {
            unreachable.remove(&controller.id);
        }
    }
}

async fn sender(
    state: Arc<State>,
    controller: Controller,
    mut conn: DDPConnection,
    mut frames: Receiver<Vec<u8>>,
) {
    let name = &controller.name;
    tracing::info!("Started sender for controller: {name}");

    // Only report changes, as there can be 40 frames a second. It's not known whether
    // the last time it was used worked, so the first send is always reported.
    let mut failing = None;
    while let Some(data) = frames.recv().await {
        match conn.write(&data) {
            Ok(_) if failing != Some(false) => {
                if failing == Some(true) {
                    tracing::info!("Controller '{name}' is reachable again");
                }
                report_unreachable(&state, &controller, None);
                failing = Some(false);
            }
            Err(e) if failing != Some(true) => {
                tracing::error!("Couldn't send to controller '{name}': {e}");
                report_unreachable(&state, &controller, Some(e.to_string()));
                failing = Some(true);
            }
            _ => {}
        }
    }

    tracing::info!("Stopped sender for controller: {name}");
}

/// Every light a test covers, in order, as its model's ID and its index in the model
fn test_lights(layout: &Layout, target: &patterns::TestTarget) -> Result<Vec<(String, usize)>> {
    let model = |id: &str| {
        layout
            .model(id)
            .with_context(|| format!("There's no model with the ID '{id}'"))
    };
    let whole = |m: &Model| {
        (0..m.nodes.len())
            .map(|n| (m.id.clone(), n))
            .collect::<Vec<_>>()
    };
    let part = |model_id: &str, submodel_id: &str| -> Result<Vec<(String, usize)>> {
        let m = model(model_id)?;
        let submodel = m
            .submodels
            .iter()
            .find(|s| s.id == submodel_id)
            .with_context(|| format!("'{}' has no submodel with the ID '{submodel_id}'", m.name))?;
        let nodes = submodel.nodes(m).into_iter();
        Ok(nodes.map(|n| (m.id.clone(), n as usize)).collect())
    };

    match target {
        patterns::TestTarget::Model { model_id } => Ok(whole(model(model_id)?)),
        patterns::TestTarget::Submodel {
            model_id,
            submodel_id,
        } => part(model_id, submodel_id),
        patterns::TestTarget::Group { group_id } => {
            let group = layout
                .group(group_id)
                .with_context(|| format!("There's no group with the ID '{group_id}'"))?;
            let mut lights = Vec::new();
            for member in &group.members {
                lights.extend(match member {
                    GroupMember::Model { model_id } => whole(model(model_id)?),
                    GroupMember::Submodel {
                        model_id,
                        submodel_id,
                    } => part(model_id, submodel_id)?,
                });
            }
            Ok(lights)
        }
    }
}

/// Where each test's lights are in a frame of the tested models, which are packed
/// together in layout order
fn plan_tests<'a>(
    layout: &Layout,
    tests: &'a [patterns::Test],
) -> Result<(Vec<Model>, Vec<PlacedTest<'a>>)> {
    let mut lights = Vec::new();
    for test in tests {
        lights.push((test_lights(layout, &test.target)?, &test.sequence));
    }

    let tested: HashSet<&str> = lights
        .iter()
        .flat_map(|(l, _)| l.iter().map(|(id, _)| id.as_str()))
        .collect();
    let models: Vec<Model> = layout
        .models
        .iter()
        .filter(|m| tested.contains(m.id.as_str()))
        .cloned()
        .collect();

    let mut starts = HashMap::new();
    let mut size = 0;
    for m in &models {
        if m.channels_per_node != 3 {
            bail!("'{}' can't be tested as it isn't RGB", m.name);
        }
        starts.insert(m.id.as_str(), size);
        size += m.nodes.len() * 3;
    }
    let placed = lights
        .iter()
        .map(|(l, sequence)| {
            let at = l
                .iter()
                .map(|(id, n)| starts[id.as_str()] + n * 3)
                .collect();
            (at, *sequence)
        })
        .collect();
    Ok((models, placed))
}

/// Where in a frame each of a test's lights goes, and what it shows
type PlacedTest<'a> = (Vec<usize>, &'a patterns::Sequence);

/// One frame of every test, with later ones over earlier ones
fn test_frame(placed: &[PlacedTest], size: usize, step: usize) -> Vec<u8> {
    let mut frame = vec![0; size];
    for (at, pattern) in placed {
        let count = at.len();
        let mut data = pattern.as_vec(count);
        // A pattern that couldn't be made has no data
        data.resize(count * 3, 0);
        if pattern.moves() && count > 0 {
            data.rotate_right((step % count) * 3);
        }
        for (light, start) in at.iter().enumerate() {
            frame[*start..start + 3].copy_from_slice(&data[light * 3..light * 3 + 3]);
        }
    }
    frame
}

/// Run test patterns on models, submodels and groups
async fn run_test(
    cancel: &CancellationToken,
    player_state: &mut Receiver<PlayerState>,
    outputs: &Outputs,
    tests: patterns::TestSpec,
) -> Result<()> {
    if tests.step_ms == 0 {
        bail!("Tests need a step time");
    }

    let (models, placed) = plan_tests(&outputs.layout, &tests.tests)?;
    let size: usize = models.iter().map(|m| m.nodes.len() * 3).sum();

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
                outputs.send(&plans, &test_frame(&placed, size, step)).await?;
                step += 1;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use ledplayr_layout::{Group, Placement, Selection, Submodel};

    use super::*;
    use crate::patterns::{Chase, Color, Sequence, Test, TestTarget};

    fn model(id: &str, strands: &[u32], submodels: Vec<Submodel>) -> Model {
        let lights: u32 = strands.iter().sum();
        Model {
            id: id.into(),
            name: id.into(),
            channels_per_node: 3,
            shape: None,
            nodes: vec![[0.0; 3]; lights as usize],
            strands: strands.to_vec(),
            placement: Placement::default(),
            submodels,
        }
    }

    /// `a` has 4 lights in two strands, with a submodel of the second strand.
    /// `b` isn't tested, and `c` has 3 lights.
    fn layout() -> Layout {
        let strand = Submodel {
            id: "s".into(),
            name: "Second".into(),
            selection: Selection::Strands(vec![1]),
        };
        Layout {
            models: vec![
                model("a", &[2, 2], vec![strand]),
                model("b", &[5], vec![]),
                model("c", &[3], vec![]),
            ],
            groups: vec![Group {
                id: "g".into(),
                name: "Group".into(),
                members: vec![
                    GroupMember::Model {
                        model_id: "c".into(),
                    },
                    GroupMember::Submodel {
                        model_id: "a".into(),
                        submodel_id: "s".into(),
                    },
                ],
            }],
            ..Layout::default()
        }
    }

    const RED: Color = Color { r: 9, g: 0, b: 0 };
    const BLUE: Color = Color { r: 0, g: 0, b: 9 };

    fn chase(color: Color) -> Sequence {
        Sequence::Chase(Chase { color, width: 1 })
    }

    fn lit(frame: &[u8]) -> Vec<u8> {
        frame.chunks(3).map(|c| c[0] + c[2] * 10).collect()
    }

    #[test]
    fn what_plays_next() {
        let show = [(Some(1), "a"), (Some(1), "b"), (None, "c")];
        assert_eq!(next_index(&show, 0, 0, 0, false, 1), Some(1));
        // One that doesn't move on plays again
        assert_eq!(next_index(&show, 2, 0, 0, false, 1), Some(2));
        assert_eq!(next_index(&show, 2, 9, 0, false, 1), Some(2));
        let once = [(Some(1), "a"), (Some(1), "b")];
        assert_eq!(next_index(&once, 1, 0, 0, false, 1), None);
        // Round again, if there are more times to go, or it repeats
        assert_eq!(next_index(&once, 1, 0, 0, false, 2), Some(0));
        assert_eq!(next_index(&once, 1, 0, 1, false, 2), None);
        assert_eq!(next_index(&once, 1, 0, 5, true, 1), Some(0));
    }

    #[test]
    fn one_that_plays_several_times_plays_again_until_it_has() {
        let show = [(Some(3), "chorus"), (Some(1), "outro")];
        assert_eq!(next_index(&show, 0, 0, 0, false, 1), Some(0));
        assert_eq!(next_index(&show, 0, 1, 0, false, 1), Some(0));
        assert_eq!(next_index(&show, 0, 2, 0, false, 1), Some(1));
    }

    #[test]
    fn a_group_is_one_string_of_lights_in_its_order() {
        let layout = layout();
        let tests = [Test {
            target: TestTarget::Group {
                group_id: "g".into(),
            },
            sequence: chase(RED),
        }];
        let (models, placed) = plan_tests(&layout, &tests).unwrap();
        let ids: Vec<_> = models.iter().map(|m| m.id.as_str()).collect();
        assert_eq!(ids, ["a", "c"]);

        // The frame is a's 4 lights then c's 3. The chase starts on c, then goes
        // on to the second strand of a.
        let frames: Vec<_> = (0..5)
            .map(|step| lit(&test_frame(&placed, 21, step)))
            .collect();
        assert_eq!(frames[0], [0, 0, 0, 0, 9, 0, 0]);
        assert_eq!(frames[3], [0, 0, 9, 0, 0, 0, 0]);
        assert_eq!(frames[4], [0, 0, 0, 9, 0, 0, 0]);
    }

    #[test]
    fn later_tests_go_over_earlier_ones() {
        let layout = layout();
        let tests = [
            Test {
                target: TestTarget::Model {
                    model_id: "a".into(),
                },
                sequence: Sequence::Solid(RED),
            },
            Test {
                target: TestTarget::Submodel {
                    model_id: "a".into(),
                    submodel_id: "s".into(),
                },
                sequence: Sequence::Solid(BLUE),
            },
        ];
        let (models, placed) = plan_tests(&layout, &tests).unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(lit(&test_frame(&placed, 12, 0)), [9, 9, 90, 90]);
    }

    #[test]
    fn missing_targets_are_an_error() {
        let tests = [Test {
            target: TestTarget::Submodel {
                model_id: "a".into(),
                submodel_id: "gone".into(),
            },
            sequence: Sequence::Solid(RED),
        }];
        assert!(plan_tests(&layout(), &tests).is_err());
    }
}
