//! The files xLights uploads, as stored by LEDPlayr before it had its own layout

use std::net::Ipv4Addr;

use anyhow::{Context, Result};
use serde::{de::Error, Deserialize, Deserializer};
use serde_json::Value;

use ledplayr_layout::Vec3;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct Model {
    pub name: String,
    /// Starts at 1
    pub start_channel: u32,
    pub channel_count: u32,
    pub channel_count_per_node: u32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Outputs {
    pub channel_outputs: Vec<ChannelOutput>,
}

#[derive(Debug, Deserialize)]
pub struct ChannelOutput {
    #[serde(deserialize_with = "boolean")]
    pub enabled: bool,
    pub universes: Vec<Universe>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Universe {
    pub description: String,
    #[serde(deserialize_with = "boolean")]
    pub active: bool,
    pub address: Ipv4Addr,
    /// Starts at 1
    pub start_channel: u32,
    pub channel_count: u32,
    #[serde(rename = "type")]
    pub universe_type: u8,
}

impl Universe {
    pub fn is_ddp(&self) -> bool {
        matches!(self.universe_type, 4 | 5)
    }
}

#[derive(Debug, Deserialize)]
pub struct Submodel {
    pub model: String,
    pub name: String,
    /// Show-wide node numbers: `(StartChannel - 1) / 3` plus the node's index
    pub nodes: Vec<u32>,
}

#[derive(Debug, Deserialize)]
pub struct Group {
    pub name: String,
    pub members: Vec<GroupMember>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum GroupMember {
    Model { name: String },
    Submodel { model: String, submodel: String },
}

/// A node from the virtual display map
#[derive(Debug, PartialEq)]
pub struct MapNode {
    /// Name of the model in xLights, which can differ from `Model::name`
    pub model: Option<String>,
    /// Starts at 0, unlike every other channel number from xLights
    pub channel: u32,
    pub position: Vec3,
}

pub fn parse_display_map(raw: &str) -> Result<Vec<MapNode>> {
    let mut model = None;
    let mut nodes = Vec::new();

    for (i, line) in raw.lines().enumerate() {
        if let Some(comment) = line.strip_prefix('#') {
            // "# Model: 'Drain Pipe', 200 nodes"
            if let Some((name, _)) = comment
                .trim()
                .strip_prefix("Model: '")
                .and_then(|c| c.rsplit_once("',"))
            {
                model = Some(name.to_string());
            }
            continue;
        }

        // The first line is the preview size, which only has two fields
        let fields: Vec<_> = line.split(',').map(str::trim).collect();
        if fields.len() < 6 {
            continue;
        }

        let invalid = || format!("Invalid display map line {}: {line}", i + 1);
        let coordinate = |f: &str| f.parse::<f32>().with_context(invalid);
        nodes.push(MapNode {
            model: model.clone(),
            channel: fields[3].parse().with_context(invalid)?,
            position: [
                coordinate(fields[0])?,
                coordinate(fields[1])?,
                coordinate(fields[2])?,
            ],
        });
    }

    Ok(nodes)
}

/// xLights isn't consistent about how it writes these
fn boolean<'de, D: Deserializer<'de>>(deserializer: D) -> Result<bool, D::Error> {
    Ok(match Value::deserialize(deserializer)? {
        Value::Bool(b) => b,
        Value::Number(n) => n.as_i64() != Some(0),
        Value::String(s) => s == "yes",
        Value::Null => false,
        _ => return Err(D::Error::custom("Expected yes or no")),
    })
}
