use ledplayr_layout::{ControllerPlan, Selection};
use serde_json::json;

use super::*;

fn old_model(name: &str, start_channel: u32, nodes: u32) -> fpp::Model {
    fpp::Model {
        name: name.into(),
        start_channel,
        channel_count: nodes * 3,
        channel_count_per_node: 3,
    }
}

fn universe(start_channel: u32, channel_count: u32) -> fpp::Universe {
    fpp::Universe {
        description: "".into(),
        active: true,
        address: [10, 0, 0, 1].into(),
        start_channel,
        channel_count,
        universe_type: 4,
    }
}

/// Two models of 3 and 2 lights, 1m apart, in a row along x
fn source(universes: Vec<fpp::Universe>) -> Source {
    Source {
        // Deliberately out of channel order, as xLights sorts by name
        models: vec![old_model("Second_One", 10, 2), old_model("First", 1, 3)],
        outputs: fpp::Outputs {
            channel_outputs: vec![fpp::ChannelOutput {
                enabled: true,
                universes,
            }],
        },
        display_map: fpp::parse_display_map(
            "# Preview Size\n500,500\n\
             # Model: 'First', 3 nodes\n0,200,0,0,3,0\n100,200,0,3,3,0\n200,200,0,6,3,0\n\
             # Model: 'Second One', 2 nodes\n300,0,0,9,3,0\n400,0,0,12,3,0\n",
        )
        .unwrap(),
        submodels: vec![fpp::Submodel {
            model: "Second_One".into(),
            name: "End".into(),
            nodes: vec![4],
        }],
        groups: vec![fpp::Group {
            name: "All".into(),
            members: vec![
                fpp::GroupMember::Submodel {
                    model: "Second_One".into(),
                    submodel: "End".into(),
                },
                fpp::GroupMember::Model {
                    name: "First".into(),
                },
            ],
        }],
    }
}

const OPTIONS: Options = Options {
    scale: 1.0,
    shift_submodels: false,
};

#[test]
fn places_models() {
    let layout = convert(source(vec![]), &OPTIONS).unwrap().layout;

    let first = &layout.models[0];
    assert_eq!(first.name, "First");
    assert_eq!(first.placement.position, [1.0, 2.0, 0.0]);
    assert_eq!(first.nodes, [[-1.0, 0.0, 0.0], [0.0; 3], [1.0, 0.0, 0.0]]);

    let second = &layout.models[1];
    assert_eq!(second.name, "Second One");
    assert_eq!(second.submodels[0].selection, Selection::Nodes(vec![1]));
    assert_eq!(layout.groups[0].members.len(), 2);
}

#[test]
fn applies_scale() {
    let options = Options {
        scale: 0.5,
        ..OPTIONS
    };
    let layout = convert(source(vec![]), &options).unwrap().layout;
    assert_eq!(layout.models[0].placement.position, [0.5, 1.0, 0.0]);
    assert_eq!(layout.models[0].nodes[0], [-0.5, 0.0, 0.0]);
}

#[test]
fn shifts_old_submodels() {
    let mut old = source(vec![]);
    old.submodels[0].nodes = vec![3];
    let options = Options {
        shift_submodels: true,
        ..OPTIONS
    };
    let layout = convert(old, &options).unwrap().layout;
    assert_eq!(
        layout.models[1].submodels[0].selection,
        Selection::Nodes(vec![1])
    );

    // Node 5 is past the end once shifted
    let mut already_fixed = source(vec![]);
    already_fixed.submodels[0].nodes = vec![4];
    assert!(convert(already_fixed, &options).is_err());
}

/// However the old outputs were cut up, controllers must get the same bytes
#[test]
fn wiring_matches_the_old_channel_ranges() {
    let frame: Vec<u8> = (1..=30).collect();

    for start in 1..=18 {
        for count in 1..=(18 - start + 1) {
            let converted = convert(source(vec![universe(start, count)]), &OPTIONS).unwrap();
            let layout = converted.layout;
            let map = layout.imported_channel_map.clone().unwrap();
            let sent = ControllerPlan::new(&layout.controllers[0], &layout, &map).apply(&frame);

            assert_eq!(sent.len(), count as usize, "start {start} count {count}");
            let old = &frame[start as usize - 1..(start + count) as usize - 1];
            for (i, (new, old)) in sent.iter().zip(old).enumerate() {
                // Part-lights and channels outside any model are turned off
                assert!(
                    new == old || *new == 0,
                    "start {start} count {count} at {i}"
                );
            }
            if (start, count) == (1, 15) {
                assert_eq!(sent, old);
                assert_eq!(layout.controllers[0].wiring.len(), 2);
                assert!(converted.warnings.is_empty());
            }
        }
    }
}

#[test]
fn finds_even_strands_only() {
    let at = |xs: &[f32]| xs.iter().map(|x| [*x, 0.0, 0.0]).collect::<Vec<_>>();

    assert_eq!(strands(&at(&[0.0, 1.0, 2.0, 9.0, 10.0, 11.0])), [3, 3]);
    assert_eq!(strands(&at(&[0.0, 1.0, 2.0, 3.0])), [4]);
    assert_eq!(strands(&at(&[0.0, 1.0, 2.0, 3.0, 9.0, 10.0])), [6]);
    assert_eq!(strands(&at(&[0.0])), [1]);
}

#[test]
fn converts_projects() {
    let mut converted = convert(source(vec![]), &OPTIONS).unwrap();
    let shockwave = json!({
        "kind": "effect3d", "effect": "shockwave3d",
        "params": { "origin": { "x": 10, "y": 0, "z": 0 }, "speed": 4, "width": 2 }
    });
    let rain = json!({
        "kind": "effect3d", "effect": "rain3d", "params": { "scale": 2, "speed": 4 }
    });
    let mut project = json!({ "layers": [
        { "target": { "type": "model", "name": "First" }, "clips": [{ "effect": shockwave }] },
        { "target": { "type": "submodel", "model": "Second_One", "submodel": "End" },
          "clips": [{ "effect": rain }] },
        { "target": { "type": "group", "name": "All", "projection_mode": "group" }, "clips": [
            { "effect": { "kind": "effect", "effect": "spiral", "dimension": "3d",
                          "params": { "center": { "x": 4, "y": 2, "z": 0 } } } },
            { "effect": { "kind": "effect", "effect": "rain", "dimension": "2d",
                          "params": { "speed": 4 } } },
            { "effect": { "kind": "effect", "effect": "plasma", "dimension": "3d",
                          "params": { "scale": 3 } } },
        ] },
        { "target": { "type": "model", "name": "Gone" }, "clips": [] },
    ]});
    converted.convert_project("Test", &mut project, 0.5);

    let layout = &converted.layout;
    let layers = &project["layers"];
    assert_eq!(layers[0]["target"]["model_id"], layout.models[0].id);
    assert_eq!(
        layers[1]["target"]["submodel_id"],
        layout.models[1].submodels[0].id
    );
    assert_eq!(layers[2]["target"]["group_id"], layout.groups[0].id);
    assert_eq!(layers[2]["target"]["projection_mode"], "group");
    assert_eq!(converted.warnings.len(), 1);

    let params = &layers[0]["clips"][0]["effect"]["params"];
    assert_eq!(params["origin"]["x"], 5.0);
    assert_eq!(params["speed"], 2.0);
    assert_eq!(params["width"], 1.0);
    let params = &layers[1]["clips"][0]["effect"]["params"];
    assert_eq!(params["scale"], 4.0);
    assert_eq!(params["speed"], 4);
    let clips = &layers[2]["clips"];
    assert_eq!(clips[0]["effect"]["params"]["center"]["x"], 2.0);
    // Only 3D effects are measured in metres
    assert_eq!(clips[1]["effect"]["params"]["speed"], 4);
    assert_eq!(clips[2]["effect"]["params"]["scale"], 6.0);
}
