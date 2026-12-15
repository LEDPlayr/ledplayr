//! The machine's clock and time zone, which schedules follow

use std::{
    io::ErrorKind,
    path::{Path, PathBuf},
};

use anyhow::{Context, Result};
use chrono::{DateTime, Datelike, NaiveDateTime, Timelike, Utc};
use thiserror::Error;

const ZONEINFO_DIRS: [&str; 5] = [
    "/usr/share/zoneinfo",
    "/usr/share/lib/zoneinfo",
    "/usr/lib/zoneinfo",
    "/usr/local/etc/zoneinfo",
    "/etc/zoneinfo",
];

/// Which time zone the system uses
const LOCALTIME: &str = "/etc/localtime";

#[derive(Debug, Error, PartialEq)]
pub enum ClockError {
    #[error("LEDPlayr needs to run as root, or with CAP_SYS_TIME, to set the time")]
    NotAllowed,
    #[error("This system has no time zones")]
    NoZoneinfo,
    #[error("'{0}' isn't a time zone")]
    NotAZone(String),
}

/// The folder of time zones, if there is one
pub fn zoneinfo() -> Option<&'static Path> {
    ZONEINFO_DIRS.iter().map(Path::new).find(|dir| dir.exists())
}

/// Whether a name could be a timezone, such as `Europe/London` or `Etc/GMT+1`. Real
/// ones never have a dot, which also leaves out the folder's other files, such as
/// `zone.tab`, and can't climb out of the folder with `..`.
fn is_zone_name(name: &str) -> bool {
    !name.is_empty()
        && name.split('/').all(|part| {
            !part.is_empty()
                && part
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '+'))
        })
}

/// The file for a timezone in the zoneinfo folder, if it's a timezone that's there
fn zone_file(base: &Path, name: &str) -> Option<PathBuf> {
    let path = base.join(name);
    (is_zone_name(name) && path.is_file()).then_some(path)
}

/// Every time zone, by name, sorted
pub fn zones(base: &Path) -> Vec<String> {
    fn collect(dir: &Path, prefix: &str, zones: &mut Vec<String>) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            let name = if prefix.is_empty() {
                name
            } else {
                format!("{prefix}/{name}")
            };
            match entry.file_type() {
                Ok(t) if t.is_file() && is_zone_name(&name) => zones.push(name),
                Ok(t) if t.is_dir() => collect(&entry.path(), &name, zones),
                _ => {}
            }
        }
    }

    let mut zones = Vec::new();
    collect(base, "", &mut zones);
    zones.sort();
    zones
}

/// The system's time zone, by name, if it's one from the zoneinfo folder
pub fn current_zone() -> Option<String> {
    let link = std::fs::read_link(LOCALTIME).ok()?;
    let name = link.strip_prefix(zoneinfo()?).ok()?;
    Some(name.to_string_lossy().into_owned())
}

/// Set the system's time zone, and its clock to `time` on the clock in that zone. The
/// zone goes first, so nothing reads the new time in the old zone.
pub fn set(time: NaiveDateTime, zone: &str) -> Result<()> {
    let caps = caps::has_cap(
        None,
        caps::CapSet::Effective,
        caps::Capability::CAP_SYS_TIME,
    )
    .unwrap_or(false);
    if !caps && !rustix::process::geteuid().is_root() {
        return Err(ClockError::NotAllowed.into());
    }

    let base = zoneinfo().ok_or(ClockError::NoZoneinfo)?;
    let file = zone_file(base, zone).ok_or_else(|| ClockError::NotAZone(zone.into()))?;
    let time = in_zone(time, zone, &file)?;

    set_zone(&file, Path::new(LOCALTIME)).context("Couldn't set the time zone")?;
    set_time(time).context("The time zone was set, but the time couldn't be")?;
    Ok(())
}

/// When it's `time` on the clock in the zone `name`, read from its zoneinfo `file`. A
/// time the clocks skip, or pass twice, is read as it was before they changed.
fn in_zone(time: NaiveDateTime, name: &str, file: &Path) -> Result<DateTime<Utc>> {
    let data = std::fs::read(file).with_context(|| format!("Couldn't read the zone {name}"))?;
    let zone =
        jiff::tz::TimeZone::tzif(name, &data).map_err(|_| ClockError::NotAZone(name.into()))?;
    let civil = jiff::civil::DateTime::new(
        time.year().try_into()?,
        time.month().try_into()?,
        time.day().try_into()?,
        time.hour().try_into()?,
        time.minute().try_into()?,
        time.second().try_into()?,
        0,
    )?;
    let instant = zone.to_ambiguous_timestamp(civil).compatible()?;
    DateTime::from_timestamp(instant.as_second(), 0).context("That time is out of range")
}

/// Point `localtime` at a zone's file. A new link is made beside it, then moved over
/// it, so there's never a moment without one.
fn set_zone(file: &Path, localtime: &Path) -> std::io::Result<()> {
    let new = localtime.with_extension("ledplayr-new");
    match std::fs::remove_file(&new) {
        Err(e) if e.kind() != ErrorKind::NotFound => return Err(e),
        _ => {}
    }
    std::os::unix::fs::symlink(file, &new)?;
    std::fs::rename(&new, localtime)
}

fn set_time(time: DateTime<Utc>) -> std::io::Result<()> {
    let timespec = rustix::time::Timespec {
        tv_sec: time.timestamp(),
        tv_nsec: time.timestamp_subsec_nanos().into(),
    };
    rustix::time::clock_settime(rustix::time::ClockId::Realtime, timespec)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_timezones_are_accepted() {
        let base = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(base.path().join("America/Argentina")).unwrap();
        std::fs::create_dir_all(base.path().join("Etc")).unwrap();
        for zone in [
            "UTC",
            "America/Argentina/Buenos_Aires",
            "Etc/GMT+1",
            "zone.tab",
        ] {
            std::fs::write(base.path().join(zone), "TZif").unwrap();
        }

        for zone in ["UTC", "America/Argentina/Buenos_Aires", "Etc/GMT+1"] {
            assert_eq!(zone_file(base.path(), zone), Some(base.path().join(zone)));
        }
        for bad in [
            "../../etc/passwd",
            "/etc/passwd",
            "America/../../etc/passwd",
            "America//Argentina",
            "zone.tab",
            "America",
            "Europe/London",
            "",
        ] {
            assert_eq!(zone_file(base.path(), bad), None, "{bad}");
        }

        assert_eq!(
            zones(base.path()),
            ["America/Argentina/Buenos_Aires", "Etc/GMT+1", "UTC"]
        );
    }

    #[test]
    fn the_zone_is_replaced_by_a_link() {
        let dir = tempfile::tempdir().unwrap();
        let localtime = dir.path().join("localtime");
        let london = dir.path().join("London");
        let tokyo = dir.path().join("Tokyo");
        for zone in [&london, &tokyo] {
            std::fs::write(zone, "TZif").unwrap();
        }

        set_zone(&london, &localtime).unwrap();
        assert_eq!(std::fs::read_link(&localtime).unwrap(), london);
        set_zone(&tokyo, &localtime).unwrap();
        assert_eq!(std::fs::read_link(&localtime).unwrap(), tokyo);
        // Nothing's left beside it
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 3);
    }

    #[test]
    fn a_time_is_read_in_the_zone_chosen() {
        let base = zoneinfo().expect("tests need the system's time zones");
        let at = |zone: &str, time: &str| {
            let file = zone_file(base, zone).unwrap();
            in_zone(time.parse().unwrap(), zone, &file)
                .unwrap()
                .to_rfc3339()
        };
        // Whatever this machine's own zone is
        assert_eq!(
            at("America/New_York", "2026-12-14T17:00:00"),
            "2026-12-14T22:00:00+00:00"
        );
        assert_eq!(
            at("Europe/London", "2026-07-01T17:00:00"),
            "2026-07-01T16:00:00+00:00"
        );
        // 01:30 on the morning the clocks go back is read as the first one
        assert_eq!(
            at("Europe/London", "2026-10-25T01:30:00"),
            "2026-10-25T00:30:00+00:00"
        );
    }
}
