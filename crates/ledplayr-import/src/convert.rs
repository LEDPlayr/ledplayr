//! Turns xLights data into a layout. Nothing here touches the disk or network.

use std::collections::HashMap;

use anyhow::{bail, Result};
use ledplayr_layout as layout;
use ledplayr_layout::{ChannelMap, ChannelMapEntry, Layout, NodeRange, Vec3, WiringEntry};
use serde_json::Value;

use crate::fpp;

/// Display map units per xLights unit. The old UI divided by this, so scales,
/// meshes and camera positions are all relative to the result.
const DISPLAY_MAP_DIVISOR: f32 = 100.0;

pub struct Source {
    pub models: Vec<fpp::Model>,
    pub outputs: fpp::Outputs,
    pub display_map: Vec<fpp::MapNode>,
    pub submodels: Vec<fpp::Submodel>,
    pub groups: Vec<fpp::Group>,
}

pub struct Options {
    /// Metres per xLights unit, as shown in the old UI
    pub scale: f32,
    /// Submodels were saved before the display map numbering was fixed
    pub shift_submodels: bool,
}

pub struct Converted {
    pub layout: Layout,
    pub warnings: Vec<String>,
    ids: Ids,
}

/// Old names to new IDs
#[derive(Default)]
struct Ids {
    models: HashMap<String, String>,
    submodels: HashMap<(String, String), String>,
    groups: HashMap<String, String>,
}

fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

pub fn convert(mut source: Source, options: &Options) -> Result<Converted> {
    let mut warnings = Vec::new();
    let mut ids = Ids::default();
    source.models.sort_by_key(|m| m.start_channel);

    let mut positions = HashMap::new();
    for node in &source.display_map {
        if positions.insert(node.channel, node).is_some() {
            warnings.push(format!(
                "Channel {} is in more than one place, so only the last is kept",
                node.channel + 1
            ));
        }
    }

    let mut models = Vec::new();
    let mut map = Vec::new();
    for old in &source.models {
        let channels_per_node = old.channel_count_per_node;
        if old.start_channel == 0
            || channels_per_node == 0
            || old.channel_count % channels_per_node != 0
        {
            bail!("'{}' has invalid channel numbers", old.name);
        }
        let channel_offset = old.start_channel - 1;
        let node_count = old.channel_count / channels_per_node;

        let found: Vec<_> = (0..node_count)
            .map(|i| positions.get(&(channel_offset + i * channels_per_node)))
            .collect();
        let missing = found.iter().filter(|n| n.is_none()).count();
        if missing > 0 {
            warnings.push(format!(
                "'{}' has {missing} lights with no position, so they've been put together",
                old.name
            ));
        }
        let fallback = found
            .iter()
            .flatten()
            .next()
            .map_or([0.0; 3], |n| n.position);
        let world: Vec<Vec3> = found
            .iter()
            .map(|n| {
                n.map_or(fallback, |n| n.position)
                    .map(|c| c / DISPLAY_MAP_DIVISOR * options.scale)
            })
            .collect();

        let id = new_id();
        if ids.models.insert(old.name.clone(), id.clone()).is_some() {
            bail!("There's more than one model called '{}'", old.name);
        }

        let mut submodels = Vec::new();
        for s in source.submodels.iter().filter(|s| s.model == old.name) {
            let first = channel_offset / channels_per_node;
            let shift = u32::from(options.shift_submodels);
            let nodes = s
                .nodes
                .iter()
                .map(|n| (n + shift).checked_sub(first).filter(|n| *n < node_count))
                .collect::<Option<Vec<_>>>();
            let Some(nodes) = nodes else {
                bail!("Submodel '{}' has lights outside '{}'", s.name, old.name);
            };
            let submodel_id = new_id();
            ids.submodels
                .insert((old.name.clone(), s.name.clone()), submodel_id.clone());
            submodels.push(layout::Submodel {
                id: submodel_id,
                name: s.name.clone(),
                selection: layout::Selection::Nodes(nodes),
            });
        }

        let position = origin(&world);
        map.push(ChannelMapEntry {
            model_id: id.clone(),
            channel_offset,
            node_count,
            channels_per_node,
        });
        models.push(layout::Model {
            id,
            // xLights replaces spaces in the names it uploads, except here
            name: found
                .iter()
                .flatten()
                .find_map(|n| n.model.clone())
                .unwrap_or_else(|| old.name.clone()),
            channels_per_node,
            shape: None,
            strands: strands(&world),
            nodes: world
                .iter()
                .map(|n| [n[0] - position[0], n[1] - position[1], n[2] - position[2]])
                .collect(),
            placement: layout::Placement {
                position,
                rotation: [0.0; 3],
            },
            submodels,
        });
    }

    for s in &source.submodels {
        if !ids.models.contains_key(&s.model) {
            warnings.push(format!(
                "Submodel '{}' was dropped, as '{}' doesn't exist",
                s.name, s.model
            ));
        }
    }

    let controllers = source
        .outputs
        .channel_outputs
        .iter()
        .flat_map(|c| c.universes.iter().map(|u| (c.enabled, u)))
        .map(|(enabled, u)| controller(enabled, u, &map, &mut warnings))
        .collect();

    let groups = source
        .groups
        .iter()
        .map(|g| group(g, &mut ids, &mut warnings))
        .collect();

    let layout = Layout {
        models,
        controllers,
        groups,
        imported_channel_map: Some(ChannelMap(map)),
        ..Default::default()
    };
    layout.validate()?;

    Ok(Converted {
        layout,
        warnings,
        ids,
    })
}

/// The middle of the model's base, so it turns about its centre and sits on
/// whatever it's placed on
fn origin(nodes: &[Vec3]) -> Vec3 {
    if nodes.is_empty() {
        return [0.0; 3];
    }
    let min = |axis: usize| nodes.iter().map(|n| n[axis]).fold(f32::MAX, f32::min);
    let max = |axis: usize| nodes.iter().map(|n| n[axis]).fold(f32::MIN, f32::max);
    [(min(0) + max(0)) / 2.0, min(1), (min(2) + max(2)) / 2.0]
}

/// Split a model wherever the gap between lights is unusually large
///
/// xLights' own string counts don't reliably describe the physical prop, so
/// this goes by position. Uneven splits are more likely to be a custom shape
/// than separate strands, so those are left as one.
fn strands(nodes: &[Vec3]) -> Vec<u32> {
    let whole = vec![nodes.len() as u32];

    let gaps: Vec<f32> = nodes
        .windows(2)
        .map(|w| {
            (0..3)
                .map(|i| (w[1][i] - w[0][i]).powi(2))
                .sum::<f32>()
                .sqrt()
        })
        .collect();
    if gaps.is_empty() {
        return whole;
    }
    let mut sorted = gaps.clone();
    sorted.sort_by(f32::total_cmp);
    let limit = sorted[sorted.len() / 2] * 1.8;

    let mut counts = vec![1];
    for gap in gaps {
        match counts.last_mut() {
            Some(count) if gap <= limit => *count += 1,
            _ => counts.push(1),
        }
    }

    if counts[0] > 1 && counts.iter().all(|c| *c == counts[0]) {
        counts
    } else {
        whole
    }
}

fn controller(
    output_enabled: bool,
    universe: &fpp::Universe,
    map: &[ChannelMapEntry],
    warnings: &mut Vec<String>,
) -> layout::Controller {
    let name = match universe.description.trim() {
        "" => universe.address.to_string(),
        d => d.to_string(),
    };
    if !universe.is_ddp() {
        warnings.push(format!(
            "Controller '{name}' wasn't using DDP, but will be now"
        ));
    }

    let mut wiring = Vec::new();
    let mut skip = |wiring: &mut Vec<WiringEntry>, channels: u32| {
        warnings.push(format!(
            "Controller '{name}' has {channels} channels that aren't part of a model"
        ));
        let channels_per_node = if channels.is_multiple_of(3) { 3 } else { 1 };
        wiring.push(WiringEntry::Skip {
            skip: channels / channels_per_node,
            channels_per_node,
        });
    };

    let mut at = universe.start_channel.saturating_sub(1);
    let end = at + universe.channel_count;
    // `map` is in channel order
    for m in map {
        let model_end = m.channel_offset + m.node_count * m.channels_per_node;
        if model_end <= at || m.channel_offset >= end {
            continue;
        }
        if m.channel_offset > at {
            skip(&mut wiring, m.channel_offset - at);
            at = m.channel_offset;
        }

        // Only whole lights can be wired, so round inwards
        let start = (at - m.channel_offset).div_ceil(m.channels_per_node);
        let stop = (end.min(model_end) - m.channel_offset) / m.channels_per_node;
        let first = m.channel_offset + start * m.channels_per_node;
        if first > at {
            skip(&mut wiring, first.min(end) - at);
        }
        at = at.max(first.min(end));
        if stop > start {
            let whole = start == 0 && stop == m.node_count;
            wiring.push(WiringEntry::Model {
                model_id: m.model_id.clone(),
                range: (!whole).then_some(NodeRange {
                    start,
                    count: stop - start,
                }),
            });
            at = m.channel_offset + stop * m.channels_per_node;
        }
    }
    if at < end {
        skip(&mut wiring, end - at);
    }

    layout::Controller {
        id: new_id(),
        name,
        address: universe.address,
        enabled: output_enabled && universe.active,
        wiring,
    }
}

fn group(old: &fpp::Group, ids: &mut Ids, warnings: &mut Vec<String>) -> layout::Group {
    let id = new_id();
    ids.groups.insert(old.name.clone(), id.clone());

    let mut members = Vec::new();
    for member in &old.members {
        let converted = match member {
            fpp::GroupMember::Model { name } => {
                ids.models.get(name).map(|id| layout::GroupMember::Model {
                    model_id: id.clone(),
                })
            }
            fpp::GroupMember::Submodel { model, submodel } => ids
                .submodels
                .get(&(model.clone(), submodel.clone()))
                .map(|id| layout::GroupMember::Submodel {
                    model_id: ids.models[model].clone(),
                    submodel_id: id.clone(),
                }),
        };
        match converted {
            Some(m) => members.push(m),
            None => warnings.push(format!(
                "Group '{}' had a member that doesn't exist: {member:?}",
                old.name
            )),
        }
    }

    layout::Group {
        id,
        name: old.name.clone(),
        members,
    }
}

impl Converted {
    /// Point a sequence project's layers at IDs, and convert its distances
    pub fn convert_project(&mut self, name: &str, project: &mut Value, scale: f32) {
        let Some(layers) = project.get_mut("layers").and_then(Value::as_array_mut) else {
            return;
        };
        for layer in layers {
            if let Some(target) = layer.get_mut("target") {
                match self.target(target) {
                    Some(new) => *target = new,
                    None => self.warnings.push(format!(
                        "Project '{name}' has a layer for something that doesn't exist: {target}"
                    )),
                }
            }
            let clips = layer.get_mut("clips").and_then(Value::as_array_mut);
            for clip in clips.into_iter().flatten() {
                if let Some(effect) = clip.get_mut("effect") {
                    scale_effect(effect, scale);
                }
            }
        }
    }

    fn target(&self, old: &Value) -> Option<Value> {
        let text = |key: &str| old.get(key).and_then(Value::as_str).map(str::to_string);
        match old.get("type")?.as_str()? {
            "model" => {
                let id = self.ids.models.get(&text("name")?)?;
                Some(serde_json::json!({ "type": "model", "model_id": id }))
            }
            "submodel" => {
                let model = text("model")?;
                let model_id = self.ids.models.get(&model)?;
                let id = self.ids.submodels.get(&(model, text("submodel")?))?;
                Some(serde_json::json!({
                    "type": "submodel", "model_id": model_id, "submodel_id": id
                }))
            }
            "group" => {
                let id = self.ids.groups.get(&text("name")?)?;
                let mut new = serde_json::json!({ "type": "group", "group_id": id });
                if let Some(mode) = old.get("projection_mode") {
                    new["projection_mode"] = mode.clone();
                }
                Some(new)
            }
            _ => None,
        }
    }
}

/// Keep 3D effects looking the same at the new scale
fn scale_effect(effect: &mut Value, scale: f32) {
    let text = |key: &str| effect.get(key).and_then(Value::as_str);
    // Projects saved before there was one list of effects named them differently
    let name = match (text("kind"), text("dimension")) {
        (Some("effect3d"), _) => text("effect"),
        (Some("effect"), Some("3d")) => match text("effect") {
            Some("ripples" | "shockwave") => Some("shockwave3d"),
            Some("spiral" | "orbit") => Some("orbit3d"),
            Some("plasma") => Some("volumetric_noise"),
            Some("rain") => Some("rain3d"),
            other => other,
        },
        _ => None,
    };
    // `distances` get smaller with the layout. `frequencies` are per unit of
    // distance, so they get larger. Other settings don't involve distance.
    let (distances, frequencies): (&[&str], &[&str]) = match name {
        Some("shockwave3d") => (
            &["/origin/x", "/origin/y", "/origin/z", "/speed", "/width"],
            &[],
        ),
        Some("orbit3d") => (&["/center/x", "/center/y", "/center/z"], &[]),
        Some("rain3d" | "volumetric_noise") => (&[], &["/scale"]),
        _ => return,
    };

    let scale = f64::from(scale);
    let all = distances
        .iter()
        .map(|d| (d, scale))
        .chain(frequencies.iter().map(|f| (f, 1.0 / scale)));
    for (path, factor) in all {
        if let Some(value) = effect.pointer_mut(&format!("/params{path}")) {
            if let Some(n) = value.as_f64() {
                *value = (n * factor).into();
            }
        }
    }
}

#[cfg(test)]
mod tests;
