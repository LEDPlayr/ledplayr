//! When schedules next start, by the same rules the scheduler plays them by

use chrono::{Datelike, Days, NaiveDate, NaiveDateTime, NaiveTime, Weekday};

use crate::db::models::Schedule;

/// How far ahead to look for the next show
const LOOK_AHEAD_DAYS: u64 = 400;

/// One time a schedule is on
#[derive(Debug, Clone, PartialEq)]
pub struct Showing {
    pub schedule: String,
    pub playlist_id: i32,
    pub start: NaiveDateTime,
    pub end: NaiveDateTime,
}

fn plays_on(schedule: &Schedule, day: Weekday) -> bool {
    match day {
        Weekday::Mon => schedule.monday,
        Weekday::Tue => schedule.tuesday,
        Weekday::Wed => schedule.wednesday,
        Weekday::Thu => schedule.thursday,
        Weekday::Fri => schedule.friday,
        Weekday::Sat => schedule.saturday,
        Weekday::Sun => schedule.sunday,
    }
}

fn time_of_day(seconds: i64) -> Option<NaiveTime> {
    NaiveTime::from_num_seconds_from_midnight_opt(u32::try_from(seconds).ok()?, 0)
}

/// When `schedule` is on during `date`, if it is
fn showing_on(schedule: &Schedule, date: NaiveDate) -> Option<Showing> {
    let day = date.num_days_from_ce();
    if !schedule.enabled
        || !plays_on(schedule, date.weekday())
        || day < schedule.start_date
        || day > schedule.end_date
    {
        return None;
    }
    let start = time_of_day(schedule.start_time)?;
    let end = time_of_day(schedule.end_time)?;
    // The scheduler plays between the start and end on the same day, so a schedule that
    // ends before it starts never plays
    if end < start {
        return None;
    }
    Some(Showing {
        schedule: schedule.name.clone(),
        playlist_id: schedule.playlist_id,
        start: date.and_time(start),
        end: date.and_time(end),
    })
}

/// The shows still to start, on the first day from `now` that has any, earliest first.
/// Times are on the player's own clock, as the scheduler's are, so a show at 17:00 is at
/// 17:00 whether or not the clocks have changed.
pub fn upcoming(schedules: &[Schedule], now: NaiveDateTime) -> Vec<Showing> {
    for ahead in 0..=LOOK_AHEAD_DAYS {
        let Some(date) = now.date().checked_add_days(Days::new(ahead)) else {
            break;
        };
        let mut shows: Vec<Showing> = schedules
            .iter()
            .filter_map(|s| showing_on(s, date))
            .filter(|s| s.start > now)
            .collect();
        if !shows.is_empty() {
            shows.sort_by(|a, b| a.start.cmp(&b.start).then(a.schedule.cmp(&b.schedule)));
            return shows;
        }
    }
    Vec::new()
}

/// The schedule that's on at `now`, if any. If more than one is, the one that started
/// first, or the first by name if they started together.
pub fn on_now(schedules: &[Schedule], now: NaiveDateTime) -> Option<Showing> {
    schedules
        .iter()
        .filter_map(|s| showing_on(s, now.date()))
        .filter(|s| s.start <= now && now <= s.end)
        .min_by(|a, b| a.start.cmp(&b.start).then(a.schedule.cmp(&b.schedule)))
}

/// The showing for the scheduler to start at `now`: the one that's on, unless it's the
/// one it `played` last. So a playlist that doesn't repeat plays once a showing, rather
/// than starting again when it ends.
pub fn to_start(
    schedules: &[Schedule],
    now: NaiveDateTime,
    played: Option<&Showing>,
) -> Option<Showing> {
    on_now(schedules, now).filter(|s| Some(s) != played)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn date(y: i32, m: u32, d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, d).unwrap()
    }

    fn at(y: i32, m: u32, d: u32, h: u32, min: u32) -> NaiveDateTime {
        date(y, m, d).and_hms_opt(h, min, 0).unwrap()
    }

    /// On every day from 1 to 31 December 2026, at these hours
    fn schedule(name: &str, start: (i64, i64), end: (i64, i64), days: [bool; 7]) -> Schedule {
        Schedule {
            id: 1,
            name: name.into(),
            playlist_id: 7,
            enabled: true,
            start_date: date(2026, 12, 1).num_days_from_ce(),
            end_date: date(2026, 12, 31).num_days_from_ce(),
            start_time: start.0 * 3600 + start.1 * 60,
            end_time: end.0 * 3600 + end.1 * 60,
            monday: days[0],
            tuesday: days[1],
            wednesday: days[2],
            thursday: days[3],
            friday: days[4],
            saturday: days[5],
            sunday: days[6],
        }
    }

    const EVERY_DAY: [bool; 7] = [true; 7];
    const FRIDAYS: [bool; 7] = [false, false, false, false, true, false, false];

    #[test]
    fn later_today() {
        let s = [schedule("Evening", (17, 0), (22, 0), EVERY_DAY)];
        // 12 December 2026 is a Saturday
        let shows = upcoming(&s, at(2026, 12, 12, 9, 0));
        assert_eq!(shows.len(), 1);
        assert_eq!(shows[0].start, at(2026, 12, 12, 17, 0));
        assert_eq!(shows[0].end, at(2026, 12, 12, 22, 0));
    }

    #[test]
    fn once_today_has_started_it_is_tomorrow() {
        let s = [schedule("Evening", (17, 0), (22, 0), EVERY_DAY)];
        let shows = upcoming(&s, at(2026, 12, 12, 17, 0));
        assert_eq!(shows[0].start, at(2026, 12, 13, 17, 0));
        assert_eq!(
            on_now(&s, at(2026, 12, 12, 18, 30)).map(|s| s.start),
            Some(at(2026, 12, 12, 17, 0))
        );
        assert_eq!(on_now(&s, at(2026, 12, 12, 22, 1)), None);
    }

    #[test]
    fn only_on_its_days() {
        let s = [schedule("Fridays", (18, 0), (21, 0), FRIDAYS)];
        assert_eq!(
            upcoming(&s, at(2026, 12, 12, 9, 0))[0].start,
            at(2026, 12, 18, 18, 0)
        );
    }

    #[test]
    fn the_rest_of_today_in_order() {
        let s = [
            schedule("Late", (20, 0), (22, 0), EVERY_DAY),
            schedule("Early", (16, 0), (18, 0), EVERY_DAY),
            schedule("Fridays", (18, 0), (19, 0), FRIDAYS),
        ];
        let names = |now| {
            upcoming(&s, now)
                .into_iter()
                .map(|s| s.schedule)
                .collect::<Vec<_>>()
        };
        // A Friday
        assert_eq!(names(at(2026, 12, 18, 9, 0)), ["Early", "Fridays", "Late"]);
        assert_eq!(names(at(2026, 12, 18, 18, 30)), ["Late"]);
    }

    #[test]
    fn within_its_dates() {
        let s = [schedule("December", (17, 0), (22, 0), EVERY_DAY)];
        // Before it begins
        assert_eq!(
            upcoming(&s, at(2026, 6, 1, 12, 0))[0].start,
            at(2026, 12, 1, 17, 0)
        );
        // After it's over
        assert!(upcoming(&s, at(2026, 12, 31, 23, 0)).is_empty());
    }

    #[test]
    fn turned_off_or_impossible_ones_never_play() {
        let mut off = schedule("Off", (17, 0), (22, 0), EVERY_DAY);
        off.enabled = false;
        let backwards = schedule("Backwards", (22, 0), (2, 0), EVERY_DAY);
        assert!(upcoming(&[off, backwards], at(2026, 12, 12, 9, 0)).is_empty());
    }

    #[test]
    fn a_showing_starts_once() {
        let s = [schedule("Evening", (17, 0), (18, 0), EVERY_DAY)];
        // The scheduler starts it, and its playlist plays once and ends at 17:05
        let first = to_start(&s, at(2026, 12, 12, 17, 0), None).unwrap();
        assert_eq!(first.start, at(2026, 12, 12, 17, 0));
        // Checks for the rest of the hour don't start it again
        assert_eq!(to_start(&s, at(2026, 12, 12, 17, 5), Some(&first)), None);
        assert_eq!(to_start(&s, at(2026, 12, 12, 18, 0), Some(&first)), None);
        // The next day's showing is another one
        let next = to_start(&s, at(2026, 12, 13, 17, 0), Some(&first)).unwrap();
        assert_eq!(next.start, at(2026, 12, 13, 17, 0));
    }

    #[test]
    fn a_later_schedule_starts_after_an_earlier_one_has_played() {
        let s = [
            schedule("Early", (17, 0), (19, 0), EVERY_DAY),
            schedule("Late", (18, 0), (20, 0), EVERY_DAY),
        ];
        let early = to_start(&s, at(2026, 12, 12, 17, 0), None).unwrap();
        assert_eq!(early.schedule, "Early");
        // While Early is still on, it's the one on, and it's played
        assert_eq!(to_start(&s, at(2026, 12, 12, 18, 30), Some(&early)), None);
        // Once it's over, Late is on
        let late = to_start(&s, at(2026, 12, 12, 19, 30), Some(&early)).unwrap();
        assert_eq!(late.schedule, "Late");
    }

    #[test]
    fn schedules_starting_together_choose_by_name() {
        let one = |name| schedule(name, (17, 0), (18, 0), EVERY_DAY);
        // The same one, whichever order they're in, so the player and the Dashboard agree
        let now = at(2026, 12, 12, 17, 30);
        assert_eq!(on_now(&[one("A"), one("B")], now).unwrap().schedule, "A");
        assert_eq!(on_now(&[one("B"), one("A")], now).unwrap().schedule, "A");
    }
}
