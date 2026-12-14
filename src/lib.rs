pub mod built_info {
    include!(concat!(env!("OUT_DIR"), "/built.rs"));
}

pub mod attention;
pub mod audio;
pub mod bluetooth;
pub mod button;
pub mod clock;
pub mod config;
pub mod db;
pub mod error;
pub use ledplayr_fseq as fseq;
pub mod models;
pub mod patterns;
pub mod pictures;
pub mod player;
pub mod schedule;
pub mod state;
pub mod storage;
pub mod sync;
pub mod text;
pub mod web;
