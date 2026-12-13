//! LEDPlayr's layout. See `docs/internals/Layout.md`.
//!
//! Distances are in metres. Node indices always count from the start of their own
//! model: there are no show-wide node or channel numbers.

use std::{collections::HashSet, net::Ipv4Addr};

use serde::{Deserialize, Serialize};

mod validate;
mod wiring;

pub use validate::LayoutError;
pub use wiring::ControllerPlan;

pub const LAYOUT_VERSION: u32 = 1;

pub type Vec3 = [f32; 3];

/// Everything about the physical show, stored as one document so models and
/// wiring can't get out of step
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct Layout {
    pub version: u32,
    /// Goes up every time the layout is saved
    #[serde(default)]
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub revision: u64,
    pub models: Vec<Model>,
    pub controllers: Vec<Controller>,
    pub groups: Vec<Group>,
    /// Describes sequences that came from elsewhere, so have no map of their own
    #[serde(default)]
    pub imported_channel_map: Option<ChannelMap>,
}

impl Default for Layout {
    fn default() -> Self {
        Self {
            version: LAYOUT_VERSION,
            revision: 0,
            models: Vec::new(),
            controllers: Vec::new(),
            groups: Vec::new(),
            imported_channel_map: None,
        }
    }
}

impl Layout {
    pub fn model(&self, id: &str) -> Option<&Model> {
        self.models.iter().find(|m| m.id == id)
    }

    pub fn group(&self, id: &str) -> Option<&Group> {
        self.groups.iter().find(|g| g.id == id)
    }

    /// Identifies everything that affects how a project is rendered
    ///
    /// Names, shapes and wiring are left out, so changing them doesn't make
    /// baked sequences look out of date.
    pub fn fingerprint(&self) -> String {
        let models: Vec<_> = self
            .models
            .iter()
            .map(|m| {
                let submodels: Vec<_> = m.submodels.iter().map(|s| (&s.id, &s.selection)).collect();
                (
                    &m.id,
                    m.channels_per_node,
                    &m.nodes,
                    &m.placement,
                    submodels,
                )
            })
            .collect();
        let groups: Vec<_> = self.groups.iter().map(|g| (&g.id, &g.members)).collect();
        hash(&(models, groups))
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct Model {
    pub id: String,
    pub name: String,
    pub channels_per_node: u32,
    /// Settings the editor uses to regenerate `nodes`. Only the frontend
    /// interprets this. Imported and custom models don't have one.
    #[cfg_attr(feature = "openapi", schema(value_type = Option<Object>))]
    pub shape: Option<serde_json::Value>,
    /// Node positions relative to the model, in data order
    #[cfg_attr(feature = "openapi", schema(value_type = Vec<Vec<f32>>))]
    pub nodes: Vec<Vec3>,
    /// Number of nodes in each strand, in data order
    pub strands: Vec<u32>,
    pub placement: Placement,
    pub submodels: Vec<Submodel>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct Placement {
    #[cfg_attr(feature = "openapi", schema(value_type = Vec<f32>, min_items = 3, max_items = 3))]
    pub position: Vec3,
    /// Euler angles in radians, applied in XYZ order
    #[cfg_attr(feature = "openapi", schema(value_type = Vec<f32>, min_items = 3, max_items = 3))]
    pub rotation: Vec3,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct Submodel {
    pub id: String,
    pub name: String,
    #[serde(flatten)]
    pub selection: Selection,
}

impl Submodel {
    /// The lights in its model that it covers, in data order
    pub fn nodes(&self, model: &Model) -> Vec<u32> {
        match &self.selection {
            Selection::Nodes(nodes) => {
                let mut nodes = nodes.clone();
                nodes.sort_unstable();
                nodes
            }
            Selection::Strands(strands) => {
                let mut start = 0;
                let mut nodes = Vec::new();
                for (strand, count) in model.strands.iter().enumerate() {
                    if strands.contains(&(strand as u32)) {
                        nodes.extend(start..start + count);
                    }
                    start += count;
                }
                nodes
            }
        }
    }
}

/// The part of a model a submodel covers
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[serde(rename_all = "snake_case")]
pub enum Selection {
    Nodes(Vec<u32>),
    Strands(Vec<u32>),
}

/// An ordered set of models and submodels. Order sets the direction effects
/// cascade in, so it must be preserved.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct Group {
    pub id: String,
    pub name: String,
    pub members: Vec<GroupMember>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum GroupMember {
    Model {
        model_id: String,
    },
    Submodel {
        model_id: String,
        submodel_id: String,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct Controller {
    pub id: String,
    pub name: String,
    #[cfg_attr(feature = "openapi", schema(value_type = String, format = "ipv4"))]
    pub address: Ipv4Addr,
    pub enabled: bool,
    /// What's connected, in data order
    pub wiring: Vec<WiringEntry>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[serde(untagged)]
pub enum WiringEntry {
    Model {
        model_id: String,
        /// Only needed when a model is split, or has skipped lights part-way along
        #[serde(default, skip_serializing_if = "Option::is_none")]
        range: Option<NodeRange>,
    },
    /// Lights that exist on the wire but are always off
    Skip { skip: u32, channels_per_node: u32 },
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct NodeRange {
    pub start: u32,
    pub count: u32,
}

/// Which model each part of a sequence's frames belongs to
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[serde(transparent)]
pub struct ChannelMap(pub Vec<ChannelMapEntry>);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct ChannelMapEntry {
    pub model_id: String,
    pub channel_offset: u32,
    pub node_count: u32,
    pub channels_per_node: u32,
}

impl ChannelMap {
    /// A map with every model packed together, in layout order
    pub fn packed(models: &[Model]) -> Self {
        let mut channel_offset = 0;
        Self(
            models
                .iter()
                .map(|m| {
                    let entry = ChannelMapEntry {
                        model_id: m.id.clone(),
                        channel_offset,
                        node_count: m.nodes.len() as u32,
                        channels_per_node: m.channels_per_node,
                    };
                    channel_offset += entry.node_count * entry.channels_per_node;
                    entry
                })
                .collect(),
        )
    }

    /// The fewest channels a frame needs for this map. Frames can be longer:
    /// xLights can round a sequence's channel count up.
    pub fn channels_needed(&self) -> u32 {
        self.0
            .iter()
            .map(|e| e.channel_offset + e.node_count * e.channels_per_node)
            .max()
            .unwrap_or(0)
    }

    /// The same for every map with the same contents
    pub fn id(&self) -> String {
        hash(self)
    }

    pub fn entry(&self, model_id: &str) -> Option<&ChannelMapEntry> {
        self.0.iter().find(|e| e.model_id == model_id)
    }
}

/// 64-bit FNV-1a. Unlike the standard library's hasher, the result never
/// changes between versions, so it can be stored.
fn hash(value: &impl Serialize) -> String {
    let bytes = serde_json::to_vec(value).expect("layouts can always be serialized");
    let hash = bytes.iter().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
        (h ^ u64::from(*b)).wrapping_mul(0x0000_0100_0000_01b3)
    });
    format!("{hash:016x}")
}

fn has_duplicates<'a>(mut ids: impl Iterator<Item = &'a str>) -> Option<&'a str> {
    let mut seen = HashSet::new();
    ids.find(|id| !seen.insert(*id))
}
