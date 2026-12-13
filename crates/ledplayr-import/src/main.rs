use std::{
    fs,
    path::{Path, PathBuf},
};

use anyhow::{bail, Context, Result};
use clap::{value_parser, Arg, ArgAction, Command};
use diesel::{connection::SimpleConnection, Connection, SqliteConnection};
use serde::de::DeserializeOwned;

use convert::{Options, Source};

use ledplayr_client as client;
mod collect;
mod convert;
mod fpp;
mod merge;
mod network;
mod xlights;

/// Files that the layout replaces
const REPLACED: [&str; 5] = [
    "models.json",
    "outputs.json",
    "virtual_display_map",
    "submodels.json",
    "model_groups.json",
];

fn main() -> Result<()> {
    let path = |name: &'static str, help: &'static str| {
        Arg::new(name)
            .long(name)
            .help(help)
            .required(true)
            .value_parser(value_parser!(PathBuf))
    };
    let matches = Command::new("ledplayr-import")
        .about("Moves an xLights show into LEDPlayr")
        .subcommand_required(true)
        .subcommand(
            Command::new("convert")
                .about("Convert data from before LEDPlayr had its own layout")
                .long_about(
                    "Convert data from before LEDPlayr had its own layout.\n\n\
                     Stop LEDPlayr first. The existing data isn't changed: a converted copy \
                     is written to a new directory.",
                )
                .arg(path("database", "The existing database"))
                .arg(path("storage", "The existing storage directory"))
                .arg(path("output", "A new directory for the converted copy"))
                .arg(
                    Arg::new("scale")
                        .long("scale")
                        .help("Metres per unit in the existing 3D view")
                        .required(true)
                        .value_parser(value_parser!(f32)),
                )
                .arg(
                    Arg::new("shift-submodels")
                        .long("shift-submodels")
                        .help("Correct submodels saved before the display map numbering was fixed")
                        .action(ArgAction::SetTrue),
                ),
        )
        .subcommand(
            Command::new("xlights")
                .about("Receive a show from xLights, and import it into LEDPlayr")
                .long_about(
                    "Receive a show from xLights, and import it into LEDPlayr.\n\n\
                     This appears in xLights' FPP Connect as an FPP player. Upload to it, \
                     then press Enter. Nothing is changed in LEDPlayr until you've seen what \
                     was sent and said yes.",
                )
                .arg(
                    Arg::new("scale")
                        .long("scale")
                        .help("Metres per 100 units of xLights' layout, as for convert. Check the size it shows.")
                        .required(true)
                        .value_parser(value_parser!(f32)),
                )
                .arg(
                    Arg::new("server")
                        .long("server")
                        .help("LEDPlayr's address")
                        .default_value("http://localhost:3000"),
                )
                .arg(
                    Arg::new("port")
                        .long("port")
                        .help("The port to listen on. xLights only uses 80.")
                        .default_value("80")
                        .value_parser(value_parser!(u16)),
                )
                .arg(
                    Arg::new("keep")
                        .long("keep")
                        .help("A new directory to keep what xLights sends in")
                        .value_parser(value_parser!(PathBuf)),
                )
                .arg(
                    Arg::new("from")
                        .long("from")
                        .help("Import what was kept from an earlier upload, instead of waiting for xLights")
                        .value_parser(value_parser!(PathBuf))
                        .conflicts_with_all(["keep", "port"]),
                ),
        )
        .get_matches();

    match matches.subcommand() {
        Some(("convert", args)) => {
            let path = |name| args.get_one::<PathBuf>(name).expect("required argument");
            run_convert(
                path("database"),
                path("storage"),
                path("output"),
                &Options {
                    scale: *args.get_one("scale").expect("required argument"),
                    shift_submodels: args.get_flag("shift-submodels"),
                },
            )
        }
        Some(("xlights", args)) => xlights::run(&xlights::Options {
            scale: *args.get_one("scale").expect("required argument"),
            server: args
                .get_one::<String>("server")
                .expect("has a default")
                .clone(),
            port: *args.get_one("port").expect("has a default"),
            keep: args.get_one::<PathBuf>("keep").cloned(),
            from: args.get_one::<PathBuf>("from").cloned(),
        }),
        _ => unreachable!("a subcommand is required"),
    }
}

fn run_convert(database: &Path, storage: &Path, output: &Path, options: &Options) -> Result<()> {
    if !options.scale.is_finite() || options.scale <= 0.0 {
        bail!("The scale must be more than 0");
    }
    if output.exists() {
        bail!("{} already exists", output.display());
    }

    let other = storage.join("other");
    let source = Source {
        models: read_json(&other.join("models.json"))?.context("There's no models.json")?,
        outputs: read_json(&other.join("outputs.json"))?.context("There's no outputs.json")?,
        display_map: fpp::parse_display_map(
            &fs::read_to_string(other.join("virtual_display_map"))
                .context("Couldn't read the virtual display map")?,
        )?,
        submodels: read_json(&other.join("submodels.json"))?.unwrap_or_default(),
        groups: read_json(&other.join("model_groups.json"))?.unwrap_or_default(),
    };
    let mut converted = convert::convert(source, options)?;

    let mut projects = Vec::new();
    if storage.join("projects").exists() {
        for entry in fs::read_dir(storage.join("projects"))? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().to_string();
            let mut project = read_json(&entry.path())?.context("Project disappeared")?;
            converted.convert_project(&name, &mut project, options.scale);
            projects.push((entry.file_name(), project));
        }
    }

    // Everything has been read and converted, so start writing
    let new_storage = output.join("storage");
    copy_dir(storage, &new_storage)?;
    for file in REPLACED {
        let path = new_storage.join("other").join(file);
        if path.exists() {
            fs::remove_file(path)?;
        }
    }
    for (name, project) in projects {
        fs::write(
            new_storage.join("projects").join(name),
            serde_json::to_vec(&project)?,
        )?;
    }
    fs::write(
        new_storage.join("layout.json"),
        serde_json::to_vec(&converted.layout)?,
    )?;

    let new_database = output.join("db.sqlite");
    fs::copy(database, &new_database).context("Couldn't copy the database")?;
    scale_database(&new_database, options.scale)?;

    let layout = &converted.layout;
    println!("Converted to {}", output.display());
    println!("\nModels:");
    for m in &layout.models {
        println!(
            "  {:<24} {:>5} lights in {} strand(s), {} submodel(s)",
            m.name,
            m.nodes.len(),
            m.strands.len(),
            m.submodels.len()
        );
    }
    println!("\nControllers:");
    for c in &layout.controllers {
        println!("  {:<24} {} wired", c.name, c.wiring.len());
    }
    println!("\nGroups: {}", layout.groups.len());
    if !converted.warnings.is_empty() {
        println!("\nCheck these:");
        for w in &converted.warnings {
            println!("  - {w}");
        }
    }

    Ok(())
}

fn read_json<T: DeserializeOwned>(path: &Path) -> Result<Option<T>> {
    if !path.exists() {
        return Ok(None);
    }
    let data = fs::read(path).with_context(|| format!("Couldn't read {}", path.display()))?;
    serde_json::from_slice(&data).with_context(|| format!("Couldn't understand {}", path.display()))
}

fn copy_dir(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

/// Meshes and cameras have to stay lined up with the models
fn scale_database(path: &Path, scale: f32) -> Result<()> {
    let mut conn = SqliteConnection::establish(&path.to_string_lossy())?;
    conn.batch_execute(&format!(
        "BEGIN;
         UPDATE meshes SET
             scale_x = scale_x * {scale}, scale_y = scale_y * {scale}, scale_z = scale_z * {scale},
             pos_x = pos_x * {scale}, pos_y = pos_y * {scale}, pos_z = pos_z * {scale};
         UPDATE scenes SET
             cam_pos_x = cam_pos_x * {scale}, cam_pos_y = cam_pos_y * {scale},
             cam_pos_z = cam_pos_z * {scale}, ctrl_x = ctrl_x * {scale},
             ctrl_y = ctrl_y * {scale}, ctrl_z = ctrl_z * {scale};
         COMMIT;"
    ))?;
    Ok(())
}
