use std::net::Ipv4Addr;

use serde::Deserialize;
use time::format_description;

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
    pub multicast: Option<bool>,
    pub storage: String,
    #[serde(default = "default_uuid")]
    pub uuid: String,

    pub web: Option<WebConfig>,
    pub log: Option<LogConfig>,
    pub scheduler: Option<SchedulerConfig>,
    pub buttons: Option<Vec<ButtonConfig>>,
    pub bluetooth: Option<BluetoothConfig>,
    pub audio: Option<AudioConfig>,
}

fn default_uuid() -> String {
    "8891cdc5-6565-4218-b583-da11a8fc85b6".into()
}

#[derive(Debug, Deserialize)]
pub struct WebConfig {
    pub bind: Option<Ipv4Addr>,
    pub port: Option<u16>,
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

#[derive(Debug, Deserialize, Clone)]
pub struct ButtonConfig {
    pub id: i32,
    pub device: String,
    pub baudrate: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub struct BluetoothConfig {
    pub enabled: Option<bool>,
    pub auto_connect: Option<Vec<String>>, // MAC addresses
}

#[derive(Debug, Deserialize)]
pub struct AudioConfig {
    pub default_device: Option<String>,
}
