// @generated automatically by Diesel CLI.

diesel::table! {
    use diesel::sql_types::{Integer, Text, Float, BigInt, Nullable};
    use crate::db::models::ActionMapping;

    buttons (id) {
        id -> Integer,
        name -> Text,
        key -> Text,
        receiver -> Nullable<Text>,
        short_action -> ActionMapping,
        short_target -> Text,
        double_action -> ActionMapping,
        double_target -> Text,
        long_action -> ActionMapping,
        long_target -> Text,
        battery -> Nullable<Float>,
        error -> Text,
        last_heard -> Nullable<BigInt>,
        last_pressed -> Nullable<BigInt>,
    }
}

diesel::table! {
    channel_maps (id) {
        id -> Text,
        map -> Text,
    }
}

diesel::table! {
    meshes (id) {
        id -> Integer,
        name -> Text,
        scale_x -> Float,
        scale_y -> Float,
        scale_z -> Float,
        pos_x -> Float,
        pos_y -> Float,
        pos_z -> Float,
        rot_x -> Float,
        rot_y -> Float,
        rot_z -> Float,
        gamma -> Float,
    }
}

diesel::table! {
    playlists (id) {
        id -> Integer,
        name -> Text,
        description -> Text,
        repeat -> Bool,
        loop_count -> Integer,
        source_project -> Nullable<Text>,
    }
}

diesel::table! {
    playlists_sequences (playlist_id, sequence_id, sort_by) {
        playlist_id -> Integer,
        sequence_id -> Integer,
        sort_by -> Integer,
        enabled -> Bool,
        play_once -> Bool,
        times -> Integer,
    }
}

diesel::table! {
    scenes (id) {
        id -> Integer,
        name -> Text,
        cam_pos_x -> Float,
        cam_pos_y -> Float,
        cam_pos_z -> Float,
        cam_rot_x -> Float,
        cam_rot_y -> Float,
        cam_rot_z -> Float,
        cam_zoom -> Float,
        ctrl_x -> Float,
        ctrl_y -> Float,
        ctrl_z -> Float,
    }
}

diesel::table! {
    schedules (id) {
        id -> Integer,
        name -> Text,
        playlist_id -> Integer,
        enabled -> Bool,
        start_date -> Integer,
        end_date -> Integer,
        start_time -> BigInt,
        end_time -> BigInt,
        monday -> Bool,
        tuesday -> Bool,
        wednesday -> Bool,
        thursday -> Bool,
        friday -> Bool,
        saturday -> Bool,
        sunday -> Bool,
    }
}

diesel::table! {
    sequences (id) {
        id -> Integer,
        name -> Text,
        timestamp -> Text,
        step_time -> Integer,
        frames -> Integer,
        channels -> Integer,
        audio_track -> Nullable<Text>,
        source_project -> Nullable<Text>,
        channel_map_id -> Nullable<Text>,
        layout_fingerprint -> Nullable<Text>,
        project_fingerprint -> Nullable<Text>,
    }
}

diesel::table! {
    settings (name) {
        name -> Text,
        value -> Text,
    }
}

diesel::table! {
    variables (id) {
        id -> Integer,
        sequence_id -> Integer,
        name -> Text,
        value -> Text,
    }
}

diesel::joinable!(playlists_sequences -> playlists (playlist_id));
diesel::joinable!(playlists_sequences -> sequences (sequence_id));
diesel::joinable!(schedules -> playlists (playlist_id));
diesel::joinable!(sequences -> channel_maps (channel_map_id));
diesel::joinable!(variables -> sequences (sequence_id));

diesel::allow_tables_to_appear_in_same_query!(
    buttons,
    channel_maps,
    meshes,
    playlists,
    playlists_sequences,
    scenes,
    schedules,
    sequences,
    settings,
    variables,
);
