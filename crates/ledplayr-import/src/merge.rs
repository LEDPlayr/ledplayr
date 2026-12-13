//! Puts an imported layout together with the one LEDPlayr already has

use std::collections::{HashMap, HashSet};

use ledplayr_layout::{Controller, GroupMember, Layout, Model, WiringEntry};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Mode {
    /// Keep everything already there
    Add,
    /// Keep only what xLights sent, and what's the same as it
    Replace,
}

pub struct Merged {
    pub layout: Layout,
    /// Things the user should know
    pub notes: Vec<String>,
    /// The names of things that won't be in the layout any more
    pub removed_models: Vec<String>,
    pub removed_controllers: Vec<String>,
    pub removed_groups: Vec<String>,
    /// Model, submodel and group IDs that won't exist any more
    pub removed_ids: HashSet<String>,
}

/// A model already in the layout is the same as one from xLights if it has the same
/// name and the same number of lights, even if it's been reshaped or moved since.
fn same(existing: &Model, imported: &Model) -> bool {
    existing.name == imported.name
        && existing.nodes.len() == imported.nodes.len()
        && existing.channels_per_node == imported.channels_per_node
}

pub fn merge(existing: &Layout, mut imported: Layout, mode: Mode) -> Merged {
    let mut notes = Vec::new();
    // Only models that are staying need different names
    let mut names: HashSet<String> = match mode {
        Mode::Add => existing.models.iter().map(|m| m.name.clone()).collect(),
        Mode::Replace => HashSet::new(),
    };
    // Imported IDs to the ones already in the layout
    let mut ids = HashMap::new();
    let mut models = Vec::new();
    let mut kept = 0;

    for mut model in std::mem::take(&mut imported.models) {
        if let Some(old) = existing.models.iter().find(|m| same(m, &model)) {
            ids.insert(model.id.clone(), old.id.clone());
            models.push(old.clone());
            kept += 1;
            continue;
        }
        if names.contains(&model.name) {
            let name = unique(&format!("{} (xLights)", model.name), &names);
            notes.push(format!(
                "'{}' is already in the layout with a different number of lights, so the one \
                 from xLights is called '{name}'",
                model.name
            ));
            model.name = name;
        }
        names.insert(model.name.clone());
        models.push(model);
    }
    if kept > 0 {
        notes.push(format!(
            "{kept} model(s) are already in the layout, so they're kept as they are, along \
             with any changes made to them in LEDPlayr"
        ));
    }

    let id = |old: &String| ids.get(old).unwrap_or(old).clone();
    for controller in &mut imported.controllers {
        for entry in &mut controller.wiring {
            if let WiringEntry::Model { model_id, .. } = entry {
                *model_id = id(model_id);
            }
        }
    }
    if let Some(map) = &mut imported.imported_channel_map {
        for entry in &mut map.0 {
            entry.model_id = id(&entry.model_id);
        }
    }

    let (models, controllers) = match mode {
        Mode::Add => {
            let mut all = existing.models.clone();
            let existing_ids: HashSet<_> = all.iter().map(|m| m.id.clone()).collect();
            all.extend(models.into_iter().filter(|m| !existing_ids.contains(&m.id)));
            (
                all,
                add_controllers(existing, imported.controllers, &mut notes),
            )
        }
        Mode::Replace => (models, replace_controllers(existing, imported.controllers)),
    };

    let mut layout = Layout {
        revision: existing.revision,
        models,
        controllers,
        groups: Vec::new(),
        ..imported
    };

    // Groups only come from LEDPlayr, so keep them, without anything that's gone
    let mut removed_groups = Vec::new();
    for group in &existing.groups {
        let mut group = group.clone();
        group.members.retain(|m| member_exists(&layout, m));
        if group.members.is_empty() {
            removed_groups.push(group.name.clone());
        } else {
            if group.members.len() < existing_group_len(existing, &group.id) {
                notes.push(format!(
                    "Some of the group '{}' won't be in it any more",
                    group.name
                ));
            }
            layout.groups.push(group);
        }
    }
    layout.groups.extend(imported.groups);

    let removed_ids = removed_ids(existing, &layout);
    let present: HashSet<_> = layout.models.iter().map(|m| &m.id).collect();
    let removed_models = existing
        .models
        .iter()
        .filter(|m| !present.contains(&m.id))
        .map(|m| m.name.clone())
        .collect();
    let addresses: HashSet<_> = layout.controllers.iter().map(|c| c.address).collect();
    let removed_controllers = existing
        .controllers
        .iter()
        .filter(|c| !addresses.contains(&c.address))
        .map(|c| c.name.clone())
        .collect();

    Merged {
        layout,
        notes,
        removed_models,
        removed_controllers,
        removed_groups,
        removed_ids,
    }
}

fn existing_group_len(layout: &Layout, id: &str) -> usize {
    layout
        .groups
        .iter()
        .find(|g| g.id == id)
        .map_or(0, |g| g.members.len())
}

fn member_exists(layout: &Layout, member: &GroupMember) -> bool {
    match member {
        GroupMember::Model { model_id } => layout.model(model_id).is_some(),
        GroupMember::Submodel {
            model_id,
            submodel_id,
        } => layout
            .model(model_id)
            .is_some_and(|m| m.submodels.iter().any(|s| s.id == *submodel_id)),
    }
}

/// A controller at the same address is the same one, wired the way xLights says
fn add_controllers(
    existing: &Layout,
    imported: Vec<Controller>,
    notes: &mut Vec<String>,
) -> Vec<Controller> {
    let mut controllers = existing.controllers.clone();
    for controller in imported {
        match controllers
            .iter_mut()
            .find(|c| c.address == controller.address)
        {
            Some(old) => {
                if old.wiring != controller.wiring {
                    notes.push(format!(
                        "'{}' at {} is wired the way xLights says, instead of how it was",
                        old.name, old.address
                    ));
                }
                old.wiring = controller.wiring;
            }
            None => controllers.push(controller),
        }
    }
    controllers
}

/// Keep the IDs of controllers at the same address, so nothing else notices
fn replace_controllers(existing: &Layout, imported: Vec<Controller>) -> Vec<Controller> {
    imported
        .into_iter()
        .map(|mut controller| {
            if let Some(old) = existing
                .controllers
                .iter()
                .find(|c| c.address == controller.address)
            {
                controller.id = old.id.clone();
            }
            controller
        })
        .collect()
}

fn removed_ids(existing: &Layout, merged: &Layout) -> HashSet<String> {
    let all = |layout: &Layout| -> HashSet<String> {
        let models = layout.models.iter().flat_map(|m| {
            std::iter::once(m.id.clone()).chain(m.submodels.iter().map(|s| s.id.clone()))
        });
        models
            .chain(layout.groups.iter().map(|g| g.id.clone()))
            .collect()
    };
    all(existing).difference(&all(merged)).cloned().collect()
}

fn unique(name: &str, taken: &HashSet<String>) -> String {
    let mut candidate = name.to_string();
    let mut n = 2;
    while taken.contains(&candidate) {
        candidate = format!("{name} {n}");
        n += 1;
    }
    candidate
}

/// Whether a sequence project has a layer for something in `ids`
pub fn project_uses(project: &serde_json::Value, ids: &HashSet<String>) -> bool {
    let layers = project.get("layers").and_then(|l| l.as_array());
    layers.into_iter().flatten().any(|layer| {
        let target = layer.get("target");
        ["model_id", "submodel_id", "group_id"].iter().any(|key| {
            target
                .and_then(|t| t.get(key))
                .and_then(|v| v.as_str())
                .is_some_and(|id| ids.contains(id))
        })
    })
}

#[cfg(test)]
mod tests {
    use std::net::Ipv4Addr;

    use ledplayr_layout::{ChannelMap, ChannelMapEntry, Group, Placement, Selection, Submodel};

    use super::*;

    fn model(id: &str, name: &str, lights: usize) -> Model {
        Model {
            id: id.into(),
            name: name.into(),
            channels_per_node: 3,
            shape: None,
            nodes: vec![[0.0, 0.0, 0.0]; lights],
            strands: vec![lights as u32],
            placement: Placement::default(),
            submodels: vec![Submodel {
                id: format!("{id}-sub"),
                name: "Part".into(),
                selection: Selection::Nodes(vec![0]),
            }],
        }
    }

    fn controller(id: &str, last: u8, models: &[&str]) -> Controller {
        Controller {
            id: id.into(),
            name: format!("Controller {last}"),
            address: Ipv4Addr::new(10, 0, 0, last),
            enabled: true,
            wiring: models
                .iter()
                .map(|m| WiringEntry::Model {
                    model_id: m.to_string(),
                    range: None,
                })
                .collect(),
        }
    }

    fn existing() -> Layout {
        Layout {
            revision: 7,
            models: vec![
                model("arch", "Arch", 10),
                model("tree", "Tree", 50),
                model("star", "Star", 5),
            ],
            controllers: vec![
                controller("c1", 1, &["arch", "tree"]),
                controller("c2", 2, &["star"]),
            ],
            groups: vec![Group {
                id: "g".into(),
                name: "Everything".into(),
                members: vec![
                    GroupMember::Model {
                        model_id: "star".into(),
                    },
                    GroupMember::Submodel {
                        model_id: "arch".into(),
                        submodel_id: "arch-sub".into(),
                    },
                ],
            }],
            ..Layout::default()
        }
    }

    /// The arch is the same, the tree has more lights, and the star isn't there
    fn imported() -> Layout {
        let map = ["new-arch", "new-tree", "door"].map(|id| ChannelMapEntry {
            model_id: id.into(),
            channel_offset: 0,
            node_count: 1,
            channels_per_node: 3,
        });
        Layout {
            models: vec![
                model("new-arch", "Arch", 10),
                model("new-tree", "Tree", 60),
                model("door", "Door", 4),
            ],
            controllers: vec![controller("x1", 1, &["new-arch", "new-tree", "door"])],
            imported_channel_map: Some(ChannelMap(map.to_vec())),
            ..Layout::default()
        }
    }

    fn names(layout: &Layout) -> Vec<&str> {
        layout.models.iter().map(|m| m.name.as_str()).collect()
    }

    #[test]
    fn adding_keeps_everything_and_reuses_models_that_are_the_same() {
        let merged = merge(&existing(), imported(), Mode::Add);
        let layout = &merged.layout;
        layout.validate().unwrap();
        assert_eq!(layout.revision, 7);
        assert_eq!(
            names(layout),
            ["Arch", "Tree", "Star", "Tree (xLights)", "Door"]
        );
        assert_eq!(layout.model("arch").unwrap().submodels.len(), 1);

        let map = layout.imported_channel_map.as_ref().unwrap();
        let mapped: Vec<_> = map.0.iter().map(|e| e.model_id.as_str()).collect();
        assert_eq!(mapped, ["arch", "new-tree", "door"]);

        assert_eq!(layout.controllers.len(), 2);
        assert_eq!(layout.controllers[0].id, "c1");
        assert_eq!(layout.controllers[0].wiring.len(), 3);
        assert_eq!(layout.groups[0].members.len(), 2);
        assert!(merged.removed_models.is_empty() && merged.removed_ids.is_empty());
    }

    #[test]
    fn replacing_says_what_goes() {
        let merged = merge(&existing(), imported(), Mode::Replace);
        let layout = &merged.layout;
        layout.validate().unwrap();
        assert_eq!(names(layout), ["Arch", "Tree", "Door"]);
        assert_eq!(layout.models[0].id, "arch");
        assert_eq!(layout.controllers[0].id, "c1");
        assert_eq!(merged.removed_models, ["Tree", "Star"]);
        assert_eq!(merged.removed_controllers, ["Controller 2"]);
        // The arch's submodel is still there, so the group keeps it
        assert_eq!(layout.groups[0].members.len(), 1);
        assert!(merged.removed_ids.contains("star") && merged.removed_ids.contains("tree-sub"));
        assert!(!merged.removed_ids.contains("arch"));

        let project = serde_json::json!({ "layers": [{ "target": { "type": "model", "model_id": "star" } }] });
        assert!(project_uses(&project, &merged.removed_ids));
        let project =
            serde_json::json!({ "layers": [{ "target": { "type": "group", "group_id": "g" } }] });
        assert!(!project_uses(&project, &merged.removed_ids));
    }

    #[test]
    fn an_empty_layout_takes_everything() {
        let merged = merge(&Layout::default(), imported(), Mode::Replace);
        assert_eq!(names(&merged.layout), ["Arch", "Tree", "Door"]);
        assert!(merged.notes.is_empty());
    }
}
