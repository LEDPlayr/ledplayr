use std::net::Ipv4Addr;

use crate::{ChannelMap, Controller, Layout, NodeRange, WiringEntry};

#[derive(Debug, PartialEq)]
struct Copy {
    from: usize,
    to: usize,
    len: usize,
}

/// How to build one controller's data from a sequence's frames
///
/// Worked out once per sequence, then applied to each frame.
#[derive(Debug, Default, PartialEq)]
pub struct ControllerPlan {
    copies: Vec<Copy>,
    len: usize,
}

impl ControllerPlan {
    /// Lights the sequence has no data for stay off: models it doesn't know
    /// about, and lights added since it was made. Data for lights that no
    /// longer exist is ignored.
    pub fn new(controller: &Controller, layout: &Layout, map: &ChannelMap) -> Self {
        let mut copies: Vec<Copy> = Vec::new();
        let mut len = 0;

        for entry in &controller.wiring {
            let (model_id, range) = match entry {
                WiringEntry::Skip {
                    skip,
                    channels_per_node,
                } => {
                    len += (skip * channels_per_node) as usize;
                    continue;
                }
                WiringEntry::Model { model_id, range } => (model_id, range),
            };
            let Some(model) = layout.model(model_id) else {
                continue;
            };
            let range = range.unwrap_or(NodeRange {
                start: 0,
                count: model.nodes.len() as u32,
            });

            let source = map
                .entry(model_id)
                .filter(|e| e.channels_per_node == model.channels_per_node);
            if let Some(source) = source {
                let nodes = source
                    .node_count
                    .saturating_sub(range.start)
                    .min(range.count);
                let copy = Copy {
                    from: (source.channel_offset + range.start * source.channels_per_node) as usize,
                    to: len,
                    len: (nodes * source.channels_per_node) as usize,
                };
                match copies.last_mut() {
                    // Models are often next to each other in both places
                    Some(last)
                        if last.from + last.len == copy.from && last.to + last.len == copy.to =>
                    {
                        last.len += copy.len
                    }
                    _ if copy.len > 0 => copies.push(copy),
                    _ => {}
                }
            }

            len += (range.count * model.channels_per_node) as usize;
        }

        Self { copies, len }
    }

    /// Every light of every model, in layout order, which is how a bake lays out
    /// its frames
    pub fn whole_layout(layout: &Layout, map: &ChannelMap) -> Self {
        let wiring = layout
            .models
            .iter()
            .map(|m| WiringEntry::Model {
                model_id: m.id.clone(),
                range: None,
            })
            .collect();
        let everything = Controller {
            id: String::new(),
            name: String::new(),
            address: Ipv4Addr::UNSPECIFIED,
            enabled: true,
            wiring,
        };
        Self::new(&everything, layout, map)
    }

    /// Number of channels the controller is sent
    pub fn len(&self) -> usize {
        self.len
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    /// Whether the sequence has anything for this controller
    pub fn has_data(&self) -> bool {
        !self.copies.is_empty()
    }

    pub fn apply(&self, frame: &[u8]) -> Vec<u8> {
        let mut out = vec![0; self.len];
        for c in &self.copies {
            if let Some(available) = frame.get(c.from..frame.len().min(c.from + c.len)) {
                out[c.to..c.to + available.len()].copy_from_slice(available);
            }
        }
        out
    }
}
