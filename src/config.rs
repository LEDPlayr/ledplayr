use std::{
    env,
    net::{Ipv4Addr, SocketAddrV4},
    path::PathBuf,
};

use serde::Deserialize;
use time::format_description;

use crate::error::AppError;

#[derive(Debug, Deserialize)]
pub enum LogPeriod {
    #[serde(rename = "minute")]
    Minute,
    #[serde(rename = "hour")]
    Hour,
    #[serde(rename = "day")]
    Day,
    #[serde(rename = "never")]
    Never,
}

impl LogPeriod {
    // https://docs.rs/tracing-appender/latest/src/tracing_appender/rolling.rs.html#495
    pub fn date_format(&self) -> Vec<format_description::FormatItem<'static>> {
        match *self {
            LogPeriod::Minute => {
                format_description::parse_borrowed::<1>("[year]-[month]-[day]-[hour]-[minute]")
            }
            LogPeriod::Hour => {
                format_description::parse_borrowed::<1>("[year]-[month]-[day]-[hour]")
            }
            LogPeriod::Day => format_description::parse_borrowed::<1>("[year]-[month]-[day]"),
            LogPeriod::Never => format_description::parse_borrowed::<1>("[year]-[month]-[day]"),
        }
        .expect("Unable to create a formatter; this is a bug in tracing-appender")
    }
}

/// App Config
#[derive(Debug, Deserialize)]
pub struct Config {
    pub database_url: String,
    pub storage: String,

    pub web: Option<WebConfig>,
    pub log: Option<LogConfig>,
    pub scheduler: Option<SchedulerConfig>,
    /// Serial ports that buttons are heard through. See docs/internals/ButtonProtocol.md.
    pub receivers: Option<Vec<ReceiverConfig>>,
    /// Replaced by `receivers`. Only read to say so.
    pub buttons: Option<toml::Value>,
    pub bluetooth: Option<BluetoothConfig>,
}

impl Config {
    /// The config file to read: the one named by `CONFIG`, or else the first
    /// `ledplayr/config.toml` in the XDG config directories, which are `~/.config` and then
    /// `/etc/xdg` by default
    pub fn find() -> Result<PathBuf, AppError> {
        if let Some(path) = env::var_os("CONFIG") {
            return Ok(path.into());
        }
        xdg::BaseDirectories::with_prefix("ledplayr")
            .find_config_file("config.toml")
            .ok_or_else(|| {
                AppError::ConfigError(
                    "no config file found. Save one as ~/.config/ledplayr/config.toml or \
                     /etc/xdg/ledplayr/config.toml, or name one with the CONFIG environment \
                     variable"
                        .to_string(),
                )
            })
    }

    /// The address the web app listens on: `[web]`'s `bind` and `port`, or 0.0.0.0:3000
    pub fn web_address(&self) -> SocketAddrV4 {
        let web = self.web.as_ref();
        SocketAddrV4::new(
            web.and_then(|w| w.bind).unwrap_or(Ipv4Addr::UNSPECIFIED),
            web.and_then(|w| w.port).unwrap_or(3000),
        )
    }
}

#[derive(Debug, Deserialize)]
pub struct WebConfig {
    pub bind: Option<Ipv4Addr>,
    pub port: Option<u16>,
    /// Names LEDPlayr is reached by, other than its address, its hostname, `localhost` and
    /// `.local` names, such as a DNS name or a reverse proxy's
    pub hosts: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
pub struct LogConfig {
    pub directory: String,
    pub prefix: Option<String>,
    pub period: Option<LogPeriod>,
    pub max_files: Option<usize>,
}

#[derive(Debug, Deserialize)]
pub struct SchedulerConfig {
    pub auto_start: Option<bool>,
}

/// A serial port that passes on messages from buttons, such as from a radio
#[derive(Debug, Deserialize, Clone)]
pub struct ReceiverConfig {
    /// Shown on the Buttons page, and what buttons are added to
    pub name: String,
    pub device: String,
    pub baudrate: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub struct BluetoothConfig {
    pub enabled: Option<bool>,
    pub auto_connect: Option<Vec<String>>, // MAC addresses
}
