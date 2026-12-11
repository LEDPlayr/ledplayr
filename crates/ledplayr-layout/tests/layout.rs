use ledplayr_layout::*;

fn model(id: &str, nodes: u32) -> Model {
    Model {
        id: id.into(),
        name: id.into(),
        channels_per_node: 3,
        shape: None,
        nodes: vec![[0.0; 3]; nodes as usize],
        strands: vec![nodes],
        placement: Placement::default(),
        submodels: vec![],
    }
}

fn wired(model_id: &str) -> WiringEntry {
    WiringEntry::Model {
        model_id: model_id.into(),
        range: None,
    }
}

fn part(model_id: &str, start: u32, count: u32) -> WiringEntry {
    WiringEntry::Model {
        model_id: model_id.into(),
        range: Some(NodeRange { start, count }),
    }
}

fn controller(wiring: Vec<WiringEntry>) -> Controller {
    Controller {
        id: "c".into(),
        name: "c".into(),
        address: [10, 0, 0, 1].into(),
        enabled: true,
        wiring,
    }
}

fn layout(models: Vec<Model>, wiring: Vec<WiringEntry>) -> Layout {
    Layout {
        models,
        controllers: vec![controller(wiring)],
        ..Default::default()
    }
}

fn send(layout: &Layout, map: &ChannelMap, frame: &[u8]) -> Vec<u8> {
    ControllerPlan::new(&layout.controllers[0], layout, map).apply(frame)
}

#[test]
fn reorders_a_whole_frame_into_layout_order() {
    let mut l = layout(vec![model("a", 2), model("b", 1), model("c", 1)], vec![]);
    // Made when "a" was first and had one light fewer, and "c" didn't exist
    let map = ChannelMap::packed(&[model("b", 1), model("a", 1)]);
    l.models[2].channels_per_node = 3;
    let frame = [1, 1, 1, 2, 2, 2];
    let plan = ControllerPlan::whole_layout(&l, &map);
    assert_eq!(plan.apply(&frame), [2, 2, 2, 0, 0, 0, 1, 1, 1, 0, 0, 0]);
}

#[test]
fn follows_wiring_order_not_frame_order() {
    let l = layout(
        vec![model("a", 1), model("b", 2)],
        vec![wired("b"), wired("a")],
    );
    let map = ChannelMap::packed(&l.models);

    assert_eq!(
        send(&l, &map, &[1, 2, 3, 4, 5, 6, 7, 8, 9]),
        [4, 5, 6, 7, 8, 9, 1, 2, 3]
    );
}

#[test]
fn skipped_lights_are_off() {
    let skip = WiringEntry::Skip {
        skip: 1,
        channels_per_node: 3,
    };
    let l = layout(
        vec![model("a", 2)],
        vec![part("a", 0, 1), skip, part("a", 1, 1)],
    );
    let map = ChannelMap::packed(&l.models);

    assert_eq!(
        send(&l, &map, &[1, 2, 3, 4, 5, 6]),
        [1, 2, 3, 0, 0, 0, 4, 5, 6]
    );
}

#[test]
fn resized_models_dont_disturb_their_neighbours() {
    let old = ChannelMap::packed(&[model("a", 2), model("b", 1)]);
    let frame = [1, 1, 1, 2, 2, 2, 9, 9, 9];

    let grown = layout(
        vec![model("a", 3), model("b", 1)],
        vec![wired("a"), wired("b")],
    );
    assert_eq!(
        send(&grown, &old, &frame),
        [1, 1, 1, 2, 2, 2, 0, 0, 0, 9, 9, 9]
    );

    let shrunk = layout(
        vec![model("a", 1), model("b", 1)],
        vec![wired("a"), wired("b")],
    );
    assert_eq!(send(&shrunk, &old, &frame), [1, 1, 1, 9, 9, 9]);
}

#[test]
fn missing_data_is_off() {
    let l = layout(
        vec![model("a", 1), model("new", 1)],
        vec![wired("new"), wired("a")],
    );
    let map = ChannelMap::packed(&l.models[..1]);

    assert_eq!(send(&l, &map, &[1, 2, 3]), [0, 0, 0, 1, 2, 3]);
    // A frame that's too short must not panic
    assert_eq!(send(&l, &map, &[1]), [0, 0, 0, 1, 0, 0]);
    assert_eq!(send(&l, &map, &[]), [0; 6]);
}

#[test]
fn padding_is_allowed() {
    let map = ChannelMap::packed(&[model("a", 2)]);
    assert_eq!(map.channels_needed(), 6);
}

#[test]
fn round_trips_through_json() {
    let mut a = model("a", 2);
    a.submodels = vec![
        Submodel {
            id: "s1".into(),
            name: "Nose".into(),
            selection: Selection::Nodes(vec![1]),
        },
        Submodel {
            id: "s2".into(),
            name: "Ring".into(),
            selection: Selection::Strands(vec![0]),
        },
    ];
    let mut l = layout(
        vec![a],
        vec![
            wired("a"),
            part("a", 0, 1),
            WiringEntry::Skip {
                skip: 5,
                channels_per_node: 3,
            },
        ],
    );
    l.imported_channel_map = Some(ChannelMap::packed(&l.models));
    l.validate().unwrap();

    let json = serde_json::to_value(&l).unwrap();
    assert_eq!(json["models"][0]["submodels"][0]["nodes"][0], 1);
    assert_eq!(json["models"][0]["submodels"][1]["strands"][0], 0);
    assert_eq!(serde_json::from_value::<Layout>(json).unwrap(), l);
}

#[test]
fn rejects_broken_references() {
    let missing = layout(vec![], vec![wired("a")]);
    assert_eq!(missing.validate(), Err(LayoutError::WiredModel("c".into())));

    let too_long = layout(vec![model("a", 2)], vec![part("a", 1, 2)]);
    assert!(matches!(
        too_long.validate(),
        Err(LayoutError::WiredRange { .. })
    ));

    let twice = layout(vec![model("a", 1), model("a", 1)], vec![]);
    assert_eq!(twice.validate(), Err(LayoutError::DuplicateId("a".into())));

    let mut strands = layout(vec![model("a", 2)], vec![]);
    strands.models[0].strands = vec![1];
    assert!(matches!(
        strands.validate(),
        Err(LayoutError::Strands { .. })
    ));

    let mut group = layout(vec![model("a", 2)], vec![]);
    group.groups = vec![Group {
        id: "g".into(),
        name: "g".into(),
        members: vec![GroupMember::Submodel {
            model_id: "a".into(),
            submodel_id: "gone".into(),
        }],
    }];
    assert_eq!(group.validate(), Err(LayoutError::GroupMember("g".into())));
}

#[test]
fn fingerprint_covers_what_affects_rendering() {
    let l = layout(vec![model("a", 2)], vec![wired("a")]);
    let changed = |f: fn(&mut Layout)| {
        let mut copy = l.clone();
        f(&mut copy);
        copy.fingerprint() != l.fingerprint()
    };

    assert!(changed(|l| l.models[0].placement.position[0] = 1.0));
    assert!(changed(|l| l.models[0].nodes[1][0] = 1.0));
    assert!(!changed(|l| l.models[0].name = "new".into()));
    assert!(!changed(|l| l.controllers.clear()));
    assert!(!changed(|l| l.revision += 1));
}
