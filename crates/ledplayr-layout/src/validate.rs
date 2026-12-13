use thiserror::Error;

use crate::{has_duplicates, GroupMember, Layout, Model, Selection, WiringEntry, LAYOUT_VERSION};

#[derive(Debug, Error, PartialEq)]
pub enum LayoutError {
    #[error("Unsupported layout version {0}")]
    Version(u32),
    #[error("The ID '{0}' is used more than once")]
    DuplicateId(String),
    #[error("'{0}' must have at least one channel per node")]
    ChannelsPerNode(String),
    #[error("The strands in '{model}' add up to {strands} lights, but it has {nodes}")]
    Strands {
        model: String,
        strands: u32,
        nodes: usize,
    },
    #[error("Submodel '{submodel}' covers part of '{model}' that doesn't exist")]
    Submodel { model: String, submodel: String },
    #[error("Controller '{0}' uses a model that doesn't exist")]
    WiredModel(String),
    #[error("Controller '{controller}' uses lights that '{model}' doesn't have")]
    WiredRange { controller: String, model: String },
    #[error("Group '{0}' uses a model or submodel that doesn't exist")]
    GroupMember(String),
}

impl Model {
    fn validate(&self) -> Result<(), LayoutError> {
        if self.channels_per_node == 0 {
            return Err(LayoutError::ChannelsPerNode(self.name.clone()));
        }

        let strands = self.strands.iter().sum();
        if strands as usize != self.nodes.len() {
            return Err(LayoutError::Strands {
                model: self.name.clone(),
                strands,
                nodes: self.nodes.len(),
            });
        }

        if let Some(id) = has_duplicates(self.submodels.iter().map(|s| s.id.as_str())) {
            return Err(LayoutError::DuplicateId(id.to_string()));
        }
        for submodel in &self.submodels {
            let (indices, len) = match &submodel.selection {
                Selection::Nodes(n) => (n, self.nodes.len()),
                Selection::Strands(s) => (s, self.strands.len()),
            };
            if indices.iter().any(|i| *i as usize >= len) {
                return Err(LayoutError::Submodel {
                    model: self.name.clone(),
                    submodel: submodel.name.clone(),
                });
            }
        }

        Ok(())
    }
}

impl Layout {
    /// Check that everything the layout refers to exists
    pub fn validate(&self) -> Result<(), LayoutError> {
        if self.version != LAYOUT_VERSION {
            return Err(LayoutError::Version(self.version));
        }

        let ids = [
            has_duplicates(self.models.iter().map(|m| m.id.as_str())),
            has_duplicates(self.controllers.iter().map(|c| c.id.as_str())),
            has_duplicates(self.groups.iter().map(|g| g.id.as_str())),
        ];
        if let Some(id) = ids.into_iter().flatten().next() {
            return Err(LayoutError::DuplicateId(id.to_string()));
        }

        for model in &self.models {
            model.validate()?;
        }

        for controller in &self.controllers {
            for entry in &controller.wiring {
                match entry {
                    WiringEntry::Model { model_id, range } => {
                        let model = self
                            .model(model_id)
                            .ok_or_else(|| LayoutError::WiredModel(controller.name.clone()))?;
                        let fits = range.is_none_or(|r| {
                            r.start as usize + r.count as usize <= model.nodes.len()
                        });
                        if !fits {
                            return Err(LayoutError::WiredRange {
                                controller: controller.name.clone(),
                                model: model.name.clone(),
                            });
                        }
                    }
                    WiringEntry::Skip {
                        channels_per_node, ..
                    } => {
                        if *channels_per_node == 0 {
                            return Err(LayoutError::ChannelsPerNode(controller.name.clone()));
                        }
                    }
                }
            }
        }

        for group in &self.groups {
            let exists = |member: &GroupMember| match member {
                GroupMember::Model { model_id } => self.model(model_id).is_some(),
                GroupMember::Submodel {
                    model_id,
                    submodel_id,
                } => self
                    .model(model_id)
                    .is_some_and(|m| m.submodels.iter().any(|s| s.id == *submodel_id)),
            };
            if !group.members.iter().all(exists) {
                return Err(LayoutError::GroupMember(group.name.clone()));
            }
        }

        Ok(())
    }
}
