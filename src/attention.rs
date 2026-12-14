//! Anything that would stop the show looking right, for the home page

use std::collections::{HashMap, HashSet};

use chrono::TimeZone;

use chrono::{DateTime, Datelike, Local, NaiveDateTime};
use ledplayr_layout::{Layout, WiringEntry};
use serde::Serialize;
use utoipa::ToSchema;

use crate::{
    config::ReceiverConfig,
    db::models::{Button, PlaylistAndSeq, Schedule, Sequence},
    models::PlayerStatus,
    schedule,
    state::Unreachable,
};

/// What's wrong, so the page can offer the right way to put it right
#[derive(Debug, Clone, Copy, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ProblemKind {
    /// A show should be on, but the scheduler isn't running
    SchedulerStopped,
    NoLayout,
    /// The player couldn't send to a controller the last time it tried
    Unreachable,
    /// A controller that's turned off has lights wired to it
    ControllerOff,
    /// Lights that aren't wired to any controller
    Unwired,
    /// A scheduled playlist has nothing to play
    EmptyPlaylist,
    /// A sequence was baked before the layout last changed
    OutOfDate,
    /// A project's been changed since the sequence the show plays was baked from it
    ProjectChanged,
    /// A sequence's file, or its audio, is missing
    MissingFile,
    /// A button's battery is running out
    LowBattery,
    /// A receiver's port isn't open, so its buttons can't be heard
    ReceiverClosed,
    /// A button that was heard from hasn't been for a while
    ButtonQuiet,
    /// Buttons added to a receiver that isn't in the config any more
    ReceiverGone,
}

/// One thing that needs attention
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct Problem {
    pub kind: ProblemKind,
    #[schema(example = "wled-roof couldn't be sent to, since 16:31: Network is unreachable")]
    pub message: String,
    /// The page where it's put right
    #[schema(example = "/controllers")]
    pub link: Option<String>,
}

/// Everything the checks need to know
pub struct Facts<'a> {
    pub now: DateTime<Local>,
    pub status: &'a PlayerStatus,
    pub layout: Option<&'a Layout>,
    pub schedules: &'a [Schedule],
    pub playlists: &'a [PlaylistAndSeq],
    pub unreachable: &'a HashMap<String, Unreachable>,
    /// Whether a sequence file, or a media file when `media` is set, is there
    pub exists: &'a dyn Fn(&str, bool) -> bool,
    pub buttons: &'a [Button],
    pub receivers: &'a [ReceiverConfig],
    /// The receivers whose port is open, by name
    pub open: &'a HashSet<String>,
    /// Each project's fingerprint, as it was last saved, by name, if it has one
    pub projects: &'a HashMap<String, String>,
}

/// Buttons report at least every 5 minutes, so one quiet for this long needs looking at
const QUIET_AFTER_S: i64 = 15 * 60;

/// A button's battery below this percentage needs changing, as the Buttons page shows
const LOW_BATTERY: f32 = 20.0;

fn problem(kind: ProblemKind, message: String, link: Option<&str>) -> Problem {
    Problem {
        kind,
        message,
        link: link.map(str::to_owned),
    }
}

/// A sequence's name, without the `.fseq` it's kept as
fn sequence_name(file: &str) -> &str {
    file.strip_suffix(".fseq").unwrap_or(file)
}

/// `a`, `a and b`, or `a, b and c`
fn list(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// When something happened, as a time if it was today
fn when(at: DateTime<Local>, now: DateTime<Local>) -> String {
    if at.date_naive() == now.date_naive() {
        at.format("%H:%M").to_string()
    } else {
        at.format("%-d %b %H:%M").to_string()
    }
}

pub fn check(facts: &Facts) -> Vec<Problem> {
    let now = facts.now.naive_local();
    let mut problems = Vec::new();

    if let Some(show) = schedule::on_now(facts.schedules, now) {
        if *facts.status == PlayerStatus::Stopped {
            problems.push(problem(
                ProblemKind::SchedulerStopped,
                format!(
                    "The scheduler isn't running, but {} should be on until {}.",
                    show.schedule,
                    show.end.format("%H:%M")
                ),
                None,
            ));
        }
    }

    match facts.layout {
        Some(layout) => check_layout(facts, layout, &mut problems),
        None => problems.push(problem(
            ProblemKind::NoLayout,
            "There's no layout, so nothing can be played.".into(),
            Some("/layout"),
        )),
    }

    check_playlists(facts, now, &mut problems);
    check_buttons(facts, &mut problems);
    problems
}

fn button_name(b: &Button) -> String {
    if b.name.is_empty() {
        format!("Button {}", b.id)
    } else {
        b.name.clone()
    }
}

/// Receivers that aren't open, and buttons that have gone quiet or are running out of
/// battery, each kind together
fn check_buttons(facts: &Facts, problems: &mut Vec<Problem>) {
    for receiver in facts.receivers {
        if !facts.open.contains(&receiver.name) {
            problems.push(problem(
                ProblemKind::ReceiverClosed,
                format!(
                    "Receiver {} at {} isn't open, so its buttons can't be heard. Check it's plugged in.",
                    receiver.name, receiver.device
                ),
                Some("/buttons"),
            ));
        }
    }

    // Buttons on a receiver that's gone, by receiver, in the order they're first found
    let mut gone: Vec<(&str, Vec<String>)> = Vec::new();
    for b in facts.buttons {
        let Some(receiver) = b.receiver.as_deref() else {
            continue;
        };
        if facts.receivers.iter().any(|r| r.name == receiver) {
            continue;
        }
        match gone.iter_mut().find(|(r, _)| *r == receiver) {
            Some((_, names)) => names.push(button_name(b)),
            None => gone.push((receiver, vec![button_name(b)])),
        }
    }
    for (receiver, names) in gone {
        let one = names.len() == 1;
        problems.push(problem(
            ProblemKind::ReceiverGone,
            format!(
                "{} {} on receiver {receiver}, which isn't in the config, so {} refused. Move {} to another receiver, or add {receiver} back to the config.",
                list(&names),
                if one { "is" } else { "are" },
                if one { "it's" } else { "they're" },
                if one { "it" } else { "them" },
            ),
            Some("/buttons"),
        ));
    }

    // Only ones heard from before: a new button hasn't had a chance yet
    let now = facts.now.timestamp();
    let quiet: Vec<String> = facts
        .buttons
        .iter()
        .filter_map(|b| {
            let heard = b.last_heard.filter(|h| now - h > QUIET_AFTER_S)?;
            let since = Local.timestamp_opt(heard, 0).single()?;
            Some(format!(
                "{} (since {})",
                button_name(b),
                when(since, facts.now)
            ))
        })
        .collect();
    if !quiet.is_empty() {
        problems.push(problem(
            ProblemKind::ButtonQuiet,
            format!(
                "{} {} been heard from for a while: {} battery may be flat, or {} out of range.",
                list(&quiet),
                if quiet.len() == 1 {
                    "hasn't"
                } else {
                    "haven't"
                },
                if quiet.len() == 1 { "its" } else { "their" },
                if quiet.len() == 1 {
                    "it may be"
                } else {
                    "they may be"
                },
            ),
            Some("/buttons"),
        ));
    }

    let low: Vec<String> = facts
        .buttons
        .iter()
        .filter_map(|b| {
            let battery = b.battery.filter(|b| *b < LOW_BATTERY)?;
            Some(format!("{} ({}%)", button_name(b), battery.round()))
        })
        .collect();
    if !low.is_empty() {
        problems.push(problem(
            ProblemKind::LowBattery,
            format!(
                "{} {} low on battery.",
                list(&low),
                if low.len() == 1 { "is" } else { "are" }
            ),
            Some("/buttons"),
        ));
    }
}

fn check_layout(facts: &Facts, layout: &Layout, problems: &mut Vec<Problem>) {
    let model_name = |id: &str| layout.model(id).map(|m| m.name.clone());

    // Controllers that failed the same way at the same time, such as when the network's
    // down, are said together, in the layout's order
    let mut unreachable: Vec<((String, &str), Vec<String>)> = Vec::new();
    for controller in layout.controllers.iter().filter(|c| c.enabled) {
        if let Some(failed) = facts.unreachable.get(&controller.id) {
            let key = (when(failed.since, facts.now), failed.error.as_str());
            match unreachable.iter_mut().find(|(k, _)| *k == key) {
                Some((_, names)) => names.push(controller.name.clone()),
                None => unreachable.push((key, vec![controller.name.clone()])),
            }
        }
    }
    for ((since, error), names) in unreachable {
        problems.push(problem(
            ProblemKind::Unreachable,
            format!(
                "{} couldn't be sent to, since {since}: {error}",
                list(&names)
            ),
            Some("/controllers"),
        ));
    }

    for controller in layout.controllers.iter().filter(|c| !c.enabled) {
        let mut wired: Vec<String> = Vec::new();
        for entry in &controller.wiring {
            if let WiringEntry::Model { model_id, .. } = entry {
                if let Some(name) = model_name(model_id).filter(|n| !wired.contains(n)) {
                    wired.push(name);
                }
            }
        }
        if !wired.is_empty() {
            problems.push(problem(
                ProblemKind::ControllerOff,
                format!(
                    "{} is turned off, so {} won't light.",
                    controller.name,
                    list(&wired)
                ),
                Some("/controllers"),
            ));
        }
    }

    // Which of each model's lights are wired, on any controller. Ones on a controller
    // that's turned off are said above.
    let mut wired: HashMap<&str, Vec<bool>> = layout
        .models
        .iter()
        .map(|m| (m.id.as_str(), vec![false; m.nodes.len()]))
        .collect();
    for entry in layout.controllers.iter().flat_map(|c| &c.wiring) {
        let WiringEntry::Model { model_id, range } = entry else {
            continue;
        };
        let Some(lights) = wired.get_mut(model_id.as_str()) else {
            continue;
        };
        let (start, count) = match range {
            Some(r) => (r.start as usize, r.count as usize),
            None => (0, lights.len()),
        };
        let end = start.saturating_add(count).min(lights.len());
        for light in lights.iter_mut().take(end).skip(start) {
            *light = true;
        }
    }
    let unwired: Vec<String> = layout
        .models
        .iter()
        .filter_map(|m| {
            let lights = &wired[m.id.as_str()];
            match lights.iter().filter(|w| !**w).count() {
                0 => None,
                n if n == lights.len() => Some(m.name.clone()),
                n => Some(format!("{n} of {}'s {} lights", m.name, lights.len())),
            }
        })
        .collect();
    if !unwired.is_empty() {
        problems.push(problem(
            ProblemKind::Unwired,
            format!(
                "{} {} wired to a controller, so won't light.",
                list(&unwired),
                if unwired.len() == 1 && !unwired[0].contains(" lights") {
                    "isn't"
                } else {
                    "aren't"
                }
            ),
            Some("/controllers"),
        ));
    }

    let fingerprint = layout.fingerprint();
    let out_of_date: Vec<String> = scheduled_sequences(facts, facts.now.naive_local())
        .into_iter()
        .filter(|s| {
            // Anything baked before fingerprints were saved might be, too
            s.source_project.is_some() && s.layout_fingerprint.as_ref() != Some(&fingerprint)
        })
        .map(|s| sequence_name(&s.name).to_owned())
        .collect();
    if !out_of_date.is_empty() {
        problems.push(problem(
            ProblemKind::OutOfDate,
            format!(
                "{} {} baked before the layout last changed, so might not look right.",
                list(&out_of_date),
                if out_of_date.len() == 1 {
                    "was"
                } else {
                    "were"
                }
            ),
            Some("/sequences"),
        ));
    }
}

/// Playlists a schedule that's turned on will play, now or later
fn scheduled_playlists<'a>(facts: &'a Facts, now: NaiveDateTime) -> Vec<&'a PlaylistAndSeq> {
    let today = now.date().num_days_from_ce();
    let ids: HashSet<i32> = facts
        .schedules
        .iter()
        .filter(|s| s.enabled && s.end_date >= today)
        .map(|s| s.playlist_id)
        .collect();
    facts
        .playlists
        .iter()
        .filter(|(p, _)| ids.contains(&p.id))
        .collect()
}

/// The sequences they play, each once
fn scheduled_sequences<'a>(facts: &'a Facts, now: NaiveDateTime) -> Vec<&'a Sequence> {
    let mut seen = HashSet::new();
    scheduled_playlists(facts, now)
        .into_iter()
        .flat_map(|(_, sequences)| sequences)
        .filter(|s| s.enabled && seen.insert(s.sequence.id))
        .map(|s| &s.sequence)
        .collect()
}

fn check_playlists(facts: &Facts, now: NaiveDateTime, problems: &mut Vec<Problem>) {
    for (playlist, sequences) in scheduled_playlists(facts, now) {
        if !sequences.iter().any(|s| s.enabled) {
            problems.push(problem(
                ProblemKind::EmptyPlaylist,
                format!(
                    "The {} playlist is scheduled, but has nothing in it to play.",
                    playlist.name
                ),
                Some("/playlists"),
            ));
        }
    }

    // A project's chapters are baked with it, so it's named once
    let mut changed: Vec<String> = Vec::new();
    for sequence in scheduled_sequences(facts, now) {
        let (Some(project), Some(baked)) =
            (&sequence.source_project, &sequence.project_fingerprint)
        else {
            continue;
        };
        if facts
            .projects
            .get(project)
            .is_some_and(|saved| saved != baked)
            && !changed.contains(project)
        {
            changed.push(project.clone());
        }
    }
    if !changed.is_empty() {
        problems.push(problem(
            ProblemKind::ProjectChanged,
            format!(
                "{} {} changed since {} baked, so the show plays {} from before.",
                list(&changed),
                if changed.len() == 1 { "has" } else { "have" },
                if changed.len() == 1 {
                    "it was"
                } else {
                    "they were"
                },
                if changed.len() == 1 {
                    "the version"
                } else {
                    "the versions"
                },
            ),
            Some("/editor"),
        ));
    }

    for sequence in scheduled_sequences(facts, now) {
        let name = sequence_name(&sequence.name);
        let message = if !(facts.exists)(&sequence.name, false) {
            format!("{name}'s file is missing, so it can't be played.")
        } else {
            match &sequence.audio_track {
                Some(audio) if !(facts.exists)(audio, true) => {
                    format!("{name}'s audio, {audio}, is missing, so it'll play without it.")
                }
                _ => continue,
            }
        };
        problems.push(problem(
            ProblemKind::MissingFile,
            message,
            Some("/sequences"),
        ));
    }
}

#[cfg(test)]
mod tests {
    use std::net::Ipv4Addr;

    use chrono::{NaiveDate, TimeZone};
    use ledplayr_layout::{Controller, Model, NodeRange, Placement};

    use super::*;
    use crate::db::models::{Playlist, SequencePlus};

    fn model(id: &str, lights: usize) -> Model {
        Model {
            id: id.into(),
            name: id.into(),
            channels_per_node: 3,
            shape: None,
            nodes: vec![Default::default(); lights],
            strands: vec![lights as u32],
            placement: Placement::default(),
            submodels: Vec::new(),
        }
    }

    fn wire(model_id: &str, range: Option<(u32, u32)>) -> WiringEntry {
        WiringEntry::Model {
            model_id: model_id.into(),
            range: range.map(|(start, count)| NodeRange { start, count }),
        }
    }

    fn controller(id: &str, enabled: bool, wiring: Vec<WiringEntry>) -> Controller {
        Controller {
            id: id.into(),
            name: id.into(),
            address: Ipv4Addr::LOCALHOST,
            enabled,
            wiring,
        }
    }

    /// Two models, both wired to one controller
    fn layout() -> Layout {
        Layout {
            models: vec![model("Roof", 10), model("Tree", 10)],
            controllers: vec![controller(
                "wled-roof",
                true,
                vec![wire("Roof", None), wire("Tree", None)],
            )],
            ..Default::default()
        }
    }

    fn sequence(id: i32, name: &str, layout: &Layout) -> Sequence {
        Sequence {
            id,
            name: name.into(),
            timestamp: String::new(),
            step_time: 25,
            frames: 100,
            channels: 60,
            audio_track: None,
            source_project: Some("Project".into()),
            channel_map_id: None,
            layout_fingerprint: Some(layout.fingerprint()),
            project_fingerprint: None,
        }
    }

    fn playlist(id: i32, name: &str, sequences: Vec<Sequence>) -> PlaylistAndSeq {
        (
            Playlist {
                id,
                name: name.into(),
                description: String::new(),
                repeat: true,
                loop_count: 0,
                source_project: None,
            },
            sequences
                .into_iter()
                .map(|sequence| SequencePlus {
                    enabled: true,
                    play_once: false,
                    times: 1,
                    sequence,
                })
                .collect(),
        )
    }

    fn day(y: i32, m: u32, d: u32) -> i32 {
        NaiveDate::from_ymd_opt(y, m, d).unwrap().num_days_from_ce()
    }

    /// Every day in December 2026, 16:30 to 20:30
    fn schedule(playlist_id: i32) -> Schedule {
        Schedule {
            id: 1,
            name: "Evening".into(),
            playlist_id,
            enabled: true,
            start_date: day(2026, 12, 1),
            end_date: day(2026, 12, 31),
            start_time: 16 * 3600 + 30 * 60,
            end_time: 20 * 3600 + 30 * 60,
            monday: true,
            tuesday: true,
            wednesday: true,
            thursday: true,
            friday: true,
            saturday: true,
            sunday: true,
        }
    }

    fn at(d: u32, h: u32, m: u32) -> DateTime<Local> {
        Local.with_ymd_and_hms(2026, 12, d, h, m, 0).unwrap()
    }

    /// Everything that varies between tests, all fine to start with
    struct World {
        now: DateTime<Local>,
        status: PlayerStatus,
        layout: Option<Layout>,
        schedules: Vec<Schedule>,
        playlists: Vec<PlaylistAndSeq>,
        unreachable: HashMap<String, Unreachable>,
        missing: Vec<&'static str>,
        buttons: Vec<Button>,
        receivers: Vec<ReceiverConfig>,
        open: HashSet<String>,
        projects: HashMap<String, String>,
    }

    impl World {
        fn new() -> Self {
            let layout = layout();
            let playlists = vec![playlist(
                7,
                "Carols",
                vec![sequence(1, "jingle.fseq", &layout)],
            )];
            Self {
                now: at(12, 12, 0),
                status: PlayerStatus::Stopped,
                layout: Some(layout),
                schedules: vec![schedule(7)],
                playlists,
                unreachable: HashMap::new(),
                missing: Vec::new(),
                buttons: Vec::new(),
                receivers: Vec::new(),
                open: HashSet::new(),
                projects: HashMap::new(),
            }
        }

        fn check(&self) -> Vec<(ProblemKind, String)> {
            let exists = |name: &str, _media: bool| !self.missing.contains(&name);
            check(&Facts {
                now: self.now,
                status: &self.status,
                layout: self.layout.as_ref(),
                schedules: &self.schedules,
                playlists: &self.playlists,
                unreachable: &self.unreachable,
                exists: &exists,
                buttons: &self.buttons,
                receivers: &self.receivers,
                open: &self.open,
                projects: &self.projects,
            })
            .into_iter()
            .map(|p| (p.kind, p.message))
            .collect()
        }
    }

    fn button(id: i32, name: &str, battery: Option<f32>) -> Button {
        use crate::db::models::Action;
        Button {
            id,
            name: name.into(),
            key: String::new(),
            receiver: None,
            short_action: Action::NoAction,
            short_target: String::new(),
            double_action: Action::NoAction,
            double_target: String::new(),
            long_action: Action::NoAction,
            long_target: String::new(),
            battery,
            error: String::new(),
            last_heard: Some(at(12, 11, 55).timestamp()),
            last_pressed: None,
        }
    }

    #[test]
    fn low_batteries_are_said_together() {
        let mut world = World::new();
        world.buttons = vec![
            button(1, "Gate", Some(12.4)),
            button(2, "Porch", Some(80.0)),
            button(3, "", None),
            button(4, "", Some(5.0)),
        ];
        assert_eq!(
            world.check(),
            [(
                ProblemKind::LowBattery,
                "Gate (12%) and Button 4 (5%) are low on battery.".into()
            )]
        );
        world.buttons.truncate(2);
        assert_eq!(
            world.check(),
            [(
                ProblemKind::LowBattery,
                "Gate (12%) is low on battery.".into()
            )]
        );
    }

    #[test]
    fn closed_receivers_are_said() {
        let mut world = World::new();
        let receiver = |name: &str| ReceiverConfig {
            name: name.into(),
            device: format!("/dev/{name}"),
            baudrate: None,
        };
        world.receivers = vec![receiver("Garden"), receiver("Porch")];
        world.open.insert("Garden".into());
        assert_eq!(
            world.check(),
            [(
                ProblemKind::ReceiverClosed,
                "Receiver Porch at /dev/Porch isn't open, so its buttons can't be heard. Check it's plugged in.".into()
            )]
        );
    }

    #[test]
    fn buttons_on_a_receiver_thats_gone_are_said() {
        let mut world = World::new();
        world.receivers = vec![ReceiverConfig {
            name: "Garden".into(),
            device: "/dev/garden".into(),
            baudrate: None,
        }];
        world.open.insert("Garden".into());
        let on = |id, name: &str, receiver: Option<&str>| {
            let mut b = button(id, name, None);
            b.receiver = receiver.map(Into::into);
            b
        };
        world.buttons = vec![
            on(1, "Gate", Some("Old")),
            on(2, "Garden gate", Some("Garden")),
            on(3, "", Some("Old")),
            on(4, "Wifi", None),
            on(5, "Shed", Some("Barn")),
        ];
        assert_eq!(
            world.check(),
            [
                (
                    ProblemKind::ReceiverGone,
                    "Gate and Button 3 are on receiver Old, which isn't in the config, so they're refused. Move them to another receiver, or add Old back to the config.".into()
                ),
                (
                    ProblemKind::ReceiverGone,
                    "Shed is on receiver Barn, which isn't in the config, so it's refused. Move it to another receiver, or add Barn back to the config.".into()
                ),
            ]
        );
    }

    #[test]
    fn quiet_buttons_are_said_together() {
        let mut world = World::new();
        let mut gate = button(1, "Gate", None);
        gate.last_heard = Some(at(12, 11, 30).timestamp());
        let mut shed = button(2, "Shed", None);
        shed.last_heard = Some(at(10, 9, 5).timestamp());
        let mut new = button(3, "New", None);
        new.last_heard = None;
        // Heard 5 minutes ago
        let fine = button(4, "Porch", None);
        world.buttons = vec![gate, shed, new, fine];
        assert_eq!(
            world.check(),
            [(
                ProblemKind::ButtonQuiet,
                "Gate (since 11:30) and Shed (since 10 Dec 09:05) haven't been heard from for a while: their battery may be flat, or they may be out of range.".into()
            )]
        );
    }

    #[test]
    fn all_well() {
        assert_eq!(World::new().check(), []);
    }

    #[test]
    fn the_scheduler_should_be_running() {
        let mut world = World::new();
        world.now = at(12, 17, 0);
        assert_eq!(
            world.check(),
            [(
                ProblemKind::SchedulerStopped,
                "The scheduler isn't running, but Evening should be on until 20:30.".into()
            )]
        );
        world.status = PlayerStatus::Scheduler;
        assert_eq!(world.check(), []);
        // Not after the show's over
        world.status = PlayerStatus::Stopped;
        world.now = at(12, 21, 0);
        assert_eq!(world.check(), []);
    }

    #[test]
    fn a_controller_that_cant_be_sent_to() {
        let mut world = World::new();
        world.unreachable.insert(
            "wled-roof".into(),
            Unreachable {
                since: at(12, 11, 5),
                error: "Network is unreachable".into(),
            },
        );
        assert_eq!(
            world.check(),
            [(
                ProblemKind::Unreachable,
                "wled-roof couldn't be sent to, since 11:05: Network is unreachable".into()
            )]
        );
        // Others that failed the same way are said together
        let layout = world.layout.as_mut().unwrap();
        layout
            .controllers
            .push(controller("wled-tree", true, Vec::new()));
        layout
            .controllers
            .push(controller("wled-star", true, Vec::new()));
        for (id, minute) in [("wled-tree", 5), ("wled-star", 6)] {
            world.unreachable.insert(
                id.into(),
                Unreachable {
                    since: at(12, 11, minute),
                    error: "Network is unreachable".into(),
                },
            );
        }
        assert_eq!(
            world.check(),
            [
                (
                    ProblemKind::Unreachable,
                    "wled-roof and wled-tree couldn't be sent to, since 11:05: Network is unreachable"
                        .into()
                ),
                (
                    ProblemKind::Unreachable,
                    "wled-star couldn't be sent to, since 11:06: Network is unreachable".into()
                ),
            ]
        );
        world.unreachable.retain(|id, _| id == "wled-roof");
        world.unreachable.get_mut("wled-roof").unwrap().since = at(10, 18, 0);
        assert!(world.check()[0].1.contains("since 10 Dec 18:00"));
        // Not once it's taken out of the layout
        world.layout.as_mut().unwrap().controllers.clear();
        assert!(!world
            .check()
            .iter()
            .any(|(k, _)| *k == ProblemKind::Unreachable));
    }

    #[test]
    fn a_controller_that_is_turned_off() {
        let mut world = World::new();
        world.layout.as_mut().unwrap().controllers[0].enabled = false;
        assert_eq!(
            world.check(),
            [(
                ProblemKind::ControllerOff,
                "wled-roof is turned off, so Roof and Tree won't light.".into()
            )]
        );
        // With nothing wired, it doesn't matter
        world.layout.as_mut().unwrap().controllers[0].wiring.clear();
        assert!(world.check()[0].1.starts_with("Roof and Tree aren't wired"));
    }

    #[test]
    fn lights_that_arent_wired() {
        let mut world = World::new();
        let layout = world.layout.as_mut().unwrap();
        layout.models.push(model("Star", 5));
        // Baked again since, so only the wiring's wrong
        world.playlists[0].1[0].sequence.layout_fingerprint =
            world.layout.as_ref().map(Layout::fingerprint);
        assert_eq!(
            world.check(),
            [(
                ProblemKind::Unwired,
                "Star isn't wired to a controller, so won't light.".into()
            )]
        );
        // Split across two controllers, with a gap
        let layout = world.layout.as_mut().unwrap();
        layout.controllers[0].wiring[1] = wire("Tree", Some((0, 4)));
        layout.controllers.push(controller(
            "wled-tree",
            true,
            vec![wire("Tree", Some((6, 4)))],
        ));
        assert_eq!(
            world.check(),
            [(
                ProblemKind::Unwired,
                "2 of Tree's 10 lights and Star aren't wired to a controller, so won't light."
                    .into()
            )]
        );
    }

    #[test]
    fn out_of_date_sequences_only_if_scheduled() {
        let mut world = World::new();
        world.layout.as_mut().unwrap().models[0].nodes.pop();
        let stale = sequence(2, "bluey.fseq", &layout());
        world
            .playlists
            .push(playlist(8, "Unscheduled", vec![stale]));
        // jingle.fseq was baked for the old layout too, but bluey.fseq isn't scheduled
        assert_eq!(
            world.check(),
            [(
                ProblemKind::OutOfDate,
                "jingle was baked before the layout last changed, so might not look right.".into()
            )]
        );
    }

    #[test]
    fn a_project_changed_since_its_scheduled_sequence_was_baked() {
        let mut world = World::new();
        world.playlists[0].1[0].sequence.project_fingerprint = Some("a".into());
        world.projects.insert("Project".into(), "a".into());
        assert_eq!(world.check(), []);

        // Its chapters are its sequences too, but it's only said once
        let mut chapter = sequence(2, "Project - Loop.fseq", &layout());
        chapter.project_fingerprint = Some("a".into());
        world.playlists[0].1.push(SequencePlus {
            enabled: true,
            play_once: false,
            times: 1,
            sequence: chapter,
        });
        world.projects.insert("Project".into(), "b".into());
        assert_eq!(
            world.check(),
            [(
                ProblemKind::ProjectChanged,
                "Project has changed since it was baked, so the show plays the version from before."
                    .into()
            )]
        );

        // One that isn't scheduled doesn't matter yet
        world.schedules.clear();
        assert!(!world
            .check()
            .iter()
            .any(|(k, _)| *k == ProblemKind::ProjectChanged));
    }

    #[test]
    fn a_project_or_sequence_without_a_fingerprint_is_not_said_to_have_changed() {
        let mut world = World::new();
        world.projects.insert("Project".into(), "b".into());
        assert_eq!(world.check(), []);
        world.playlists[0].1[0].sequence.project_fingerprint = Some("a".into());
        world.projects.clear();
        assert_eq!(world.check(), []);
    }

    #[test]
    fn imported_sequences_are_never_out_of_date() {
        let mut world = World::new();
        world.playlists[0].1[0].sequence.source_project = None;
        world.playlists[0].1[0].sequence.layout_fingerprint = None;
        assert_eq!(world.check(), []);
    }

    #[test]
    fn a_scheduled_playlist_with_nothing_to_play() {
        let mut world = World::new();
        world.playlists[0].1[0].enabled = false;
        assert_eq!(
            world.check(),
            [(
                ProblemKind::EmptyPlaylist,
                "The Carols playlist is scheduled, but has nothing in it to play.".into()
            )]
        );
        // Not once its schedule is over
        world.now = Local.with_ymd_and_hms(2027, 1, 2, 12, 0, 0).unwrap();
        assert_eq!(world.check(), []);
        // Or turned off
        world.now = at(12, 12, 0);
        world.schedules[0].enabled = false;
        assert_eq!(world.check(), []);
    }

    #[test]
    fn missing_files() {
        let mut world = World::new();
        world.playlists[0].1[0].sequence.audio_track = Some("jingle.mp3".into());
        world.missing = vec!["jingle.mp3"];
        assert_eq!(
            world.check(),
            [(
                ProblemKind::MissingFile,
                "jingle's audio, jingle.mp3, is missing, so it'll play without it.".into()
            )]
        );
        world.missing = vec!["jingle.fseq", "jingle.mp3"];
        assert_eq!(
            world.check(),
            [(
                ProblemKind::MissingFile,
                "jingle's file is missing, so it can't be played.".into()
            )]
        );
    }

    #[test]
    fn no_layout() {
        let mut world = World::new();
        world.layout = None;
        assert_eq!(world.check()[0].0, ProblemKind::NoLayout);
    }
}
