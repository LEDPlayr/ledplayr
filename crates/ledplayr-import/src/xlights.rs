//! Moves a show straight from xLights into LEDPlayr, by pretending to be FPP

use std::{
    collections::HashSet,
    fs,
    io::{self, BufRead, Write},
    path::{Path, PathBuf},
};

use anyhow::{bail, Context, Result};
use ledplayr_fseq::{decode, parser, writer};
use ledplayr_layout::Layout;
use serde::Deserialize;
use serde_json::Value;

use crate::{
    client::{escape, Server},
    collect::{self, Collector},
    convert::{self, Source},
    fpp,
    merge::{self, Mode},
    network,
};

pub struct Options {
    /// Metres per xLights unit, as for `convert`
    pub scale: f32,
    /// LEDPlayr's address
    pub server: String,
    /// Where to listen for xLights
    pub port: u16,
    /// Where to keep what xLights sends
    pub keep: Option<PathBuf>,
    /// A collection to send through again, instead of listening for xLights
    pub from: Option<PathBuf>,
}

/// File types LEDPlayr can play
const AUDIO: [&str; 8] = ["aac", "flac", "m4a", "mp3", "oga", "ogg", "opus", "wav"];

struct Sequence {
    name: String,
    /// What to upload, which is a converted copy if LEDPlayr can't play the original
    path: PathBuf,
    converted: bool,
    seconds: f64,
}

/// Everything that would be imported
struct Plan {
    layout: Layout,
    warnings: Vec<String>,
    sequences: Vec<Sequence>,
    /// Names, and where they were saved
    media: Vec<(String, PathBuf)>,
    /// File names, and why they can't be imported
    unsupported: Vec<(String, String)>,
}

pub fn run(options: &Options) -> Result<()> {
    if !options.scale.is_finite() || options.scale <= 0.0 {
        bail!("The scale must be more than 0");
    }
    // Check LEDPlayr can be reached before xLights spends time uploading
    let server = Server::new(&options.server)?;
    let existing: Layout = server
        .get("/api/layout")?
        .expect("read LEDPlayr's layout")?;

    let replay_dir;
    let collector = match &options.from {
        Some(recording) => {
            replay_dir = tempfile::tempdir()?;
            Collector::replay(recording, &replay_dir.path().join("replay"))?
        }
        None => {
            let dir = options.keep.clone().unwrap_or_else(default_dir);
            let collector = network::receive(Collector::new(&dir)?, options.port)?;
            println!("\nEverything xLights sent is kept in {}", dir.display());
            collector
        }
    };

    let plan = plan(&collector, options.scale)?;
    let sequences: Vec<Value> = server.get("/api/sequences")?.expect("list sequences")?;
    let sequences_there: HashSet<String> = sequences
        .iter()
        .filter_map(|s| s["name"].as_str().map(String::from))
        .collect();
    let media: Vec<Value> = server.get("/api/media")?.expect("list audio")?;
    let media_there: HashSet<String> = media
        .iter()
        .filter_map(|m| m["name"].as_str().map(String::from))
        .collect();
    print_plan(&plan, &sequences_there, &media_there);

    let Some(mode) = choose_mode(&server, &existing, &plan.layout)? else {
        println!("Nothing was changed.");
        return Ok(());
    };
    import(&server, &existing, plan, mode)
}

fn default_dir() -> PathBuf {
    let seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default();
    PathBuf::from(format!("xlights-upload-{seconds}"))
}

fn plan(collector: &Collector, scale: f32) -> Result<Plan> {
    let missing = |what: &str| {
        format!(
            "xLights didn't send the {what}. In FPP Connect, make sure the models and \
             outputs are being uploaded to '{}'.",
            collect::HOSTNAME
        )
    };
    let models: Value = json(collector, collect::MODELS)?.with_context(|| missing("models"))?;
    let models = models.get("models").cloned().unwrap_or(models);
    let outputs: Value = json(collector, collect::OUTPUTS)?.with_context(|| missing("outputs"))?;
    let display_map = collector
        .config(collect::DISPLAY_MAP)?
        .with_context(|| missing("model positions"))?;

    let source = Source {
        models: Vec::<fpp::Model>::deserialize(models).context("The models weren't understood")?,
        outputs: fpp::Outputs::deserialize(outputs).context("The outputs weren't understood")?,
        display_map: fpp::parse_display_map(&String::from_utf8_lossy(&display_map))?,
        submodels: Vec::new(),
        groups: Vec::new(),
    };
    let converted = convert::convert(
        source,
        &convert::Options {
            scale,
            shift_submodels: false,
        },
    )?;
    let channels_needed = converted
        .layout
        .imported_channel_map
        .as_ref()
        .map_or(0, |m| m.channels_needed());

    let mut plan = Plan {
        layout: converted.layout,
        warnings: converted.warnings,
        sequences: Vec::new(),
        media: Vec::new(),
        unsupported: Vec::new(),
    };
    for name in collector.uploads()? {
        let path = collector.upload(&name);
        let extension = Path::new(&name)
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if extension == "fseq" {
            match sequence(collector, &name, &path, channels_needed) {
                Ok(sequence) => plan.sequences.push(sequence),
                Err(e) => plan.unsupported.push((name, format!("{e:#}"))),
            }
        } else if AUDIO.contains(&extension.as_str()) {
            plan.media.push((name, path));
        } else {
            plan.unsupported
                .push((name, "LEDPlayr only plays sequences and audio".into()));
        }
    }
    Ok(plan)
}

fn json(collector: &Collector, name: &str) -> Result<Option<Value>> {
    match collector.config(name)? {
        Some(data) => Ok(Some(serde_json::from_slice(&data)?)),
        None => Ok(None),
    }
}

/// Check a sequence, and convert it if LEDPlayr can't play it as it is
fn sequence(
    collector: &Collector,
    name: &str,
    path: &Path,
    channels_needed: u32,
) -> Result<Sequence> {
    let playable = parser::parse(path)
        .ok()
        .filter(|s| s.check_supported().is_ok());
    let (path, channels, frames, step, converted) = match playable {
        Some(s) => (
            path.to_path_buf(),
            s.channel_count,
            s.frame_count as usize,
            s.step_time_ms,
            false,
        ),
        None => {
            let decoded = decode::decode(&fs::read(path)?).context("It can't be read")?;
            let file = writer::write(
                decoded.channel_count,
                decoded.step_time_ms,
                &decoded.variables,
                &decoded.frames,
            )?;
            let dir = collector.dir().join("converted");
            fs::create_dir_all(&dir)?;
            fs::write(dir.join(name), file)?;
            (
                dir.join(name),
                decoded.channel_count,
                decoded.frame_count(),
                decoded.step_time_ms,
                true,
            )
        }
    };
    if channels < channels_needed {
        bail!(
            "It has {channels} channels, but the models from xLights need {channels_needed}, \
             so it was made for a different layout"
        );
    }
    Ok(Sequence {
        name: name.to_string(),
        path,
        converted,
        seconds: frames as f64 * f64::from(step) / 1000.0,
    })
}

fn print_plan(plan: &Plan, sequences_there: &HashSet<String>, media_there: &HashSet<String>) {
    let layout = &plan.layout;
    println!("\nxLights sent:");
    println!("\nModels:");
    for m in &layout.models {
        println!(
            "  {:<24} {:>5} lights in {} strand(s)",
            m.name,
            m.nodes.len(),
            m.strands.len()
        );
    }
    println!("\nControllers:");
    for c in &layout.controllers {
        let state = if c.enabled { "" } else { ", turned off" };
        println!(
            "  {:<24} {:<15} {} wired{state}",
            c.name,
            c.address,
            c.wiring.len()
        );
    }

    let replaces = |there: bool| {
        if there {
            "  (replaces the one in LEDPlayr)"
        } else {
            ""
        }
    };
    if !plan.sequences.is_empty() {
        println!("\nSequences:");
        for s in &plan.sequences {
            let seconds = s.seconds.round() as u64;
            let converted = if s.converted {
                "  (converted so LEDPlayr can play it)"
            } else {
                ""
            };
            println!(
                "  {:<32} {}:{:02}{converted}{}",
                s.name,
                seconds / 60,
                seconds % 60,
                replaces(sequences_there.contains(&s.name))
            );
        }
    }
    if !plan.media.is_empty() {
        println!("\nAudio:");
        for (name, _) in &plan.media {
            println!("  {name}{}", replaces(media_there.contains(name)));
        }
    }
    if !plan.unsupported.is_empty() {
        println!("\nCan't be imported:");
        for (name, why) in &plan.unsupported {
            println!("  {name}: {why}");
        }
    }
    if !plan.warnings.is_empty() {
        println!("\nCheck these:");
        for w in &plan.warnings {
            println!("  - {w}");
        }
    }
    if let Some([w, h, d]) = size(layout) {
        println!(
            "\nThe show is about {w:.1} m wide, {h:.1} m high and {d:.1} m deep. If that's \
             wrong, run again with a different --scale."
        );
    }
}

/// The size of the box every light fits in
fn size(layout: &Layout) -> Option<[f32; 3]> {
    let lights = layout.models.iter().flat_map(|m| {
        // Converted models aren't rotated
        let at = m.placement.position;
        m.nodes
            .iter()
            .map(move |n| [at[0] + n[0], at[1] + n[1], at[2] + n[2]])
    });
    let mut bounds: Option<([f32; 3], [f32; 3])> = None;
    for light in lights {
        let (min, max) = bounds.get_or_insert((light, light));
        for i in 0..3 {
            min[i] = min[i].min(light[i]);
            max[i] = max[i].max(light[i]);
        }
    }
    bounds.map(|(min, max)| [max[0] - min[0], max[1] - min[1], max[2] - min[2]])
}

fn ask(question: &str) -> Result<String> {
    print!("\n{question} ");
    io::stdout().flush()?;
    let mut answer = String::new();
    io::stdin().lock().read_line(&mut answer)?;
    Ok(answer.trim().to_lowercase())
}

fn choose_mode(server: &Server, existing: &Layout, imported: &Layout) -> Result<Option<Mode>> {
    if existing.models.is_empty() && existing.controllers.is_empty() {
        let answer = ask("Import all of this into LEDPlayr? [y/N]")?;
        return Ok((answer == "y" || answer == "yes").then_some(Mode::Replace));
    }

    println!(
        "\nLEDPlayr already has a layout, with {} model(s) and {} controller(s).",
        existing.models.len(),
        existing.controllers.len()
    );

    let add = merge::merge(existing, imported.clone(), Mode::Add);
    println!("\nAdding to it keeps everything that's there.");
    for note in &add.notes {
        println!("  - {note}");
    }

    let replace = merge::merge(existing, imported.clone(), Mode::Replace);
    println!("\nReplacing it keeps only what xLights sent.");
    let list = |what: &str, names: &[String]| {
        if !names.is_empty() {
            println!("  - These {what} would be removed: {}", names.join(", "));
        }
    };
    list("models", &replace.removed_models);
    list("controllers", &replace.removed_controllers);
    list("groups", &replace.removed_groups);
    for note in &replace.notes {
        println!("  - {note}");
    }
    let projects = projects_using(server, &replace.removed_ids)?;
    if !projects.is_empty() {
        println!(
            "  - These sequence projects have layers for things that would be removed: {}",
            projects.join(", ")
        );
    }
    if !replace.removed_models.is_empty() {
        println!("  - Sequences already in LEDPlayr won't light the models that are removed");
    }

    Ok(match ask("Add, replace, or cancel? [a/r/C]")?.as_str() {
        "a" | "add" => Some(Mode::Add),
        "r" | "replace" => Some(Mode::Replace),
        _ => None,
    })
}

fn projects_using(server: &Server, ids: &HashSet<String>) -> Result<Vec<String>> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    #[derive(Deserialize)]
    struct Summary {
        name: String,
    }
    let summaries: Vec<Summary> = server.get("/api/projects")?.expect("list projects")?;
    let mut using = Vec::new();
    for Summary { name } in summaries {
        let project: Value = server
            .get(&format!("/api/project/{}", escape(&name)))?
            .expect(&format!("read the project '{name}'"))?;
        if merge::project_uses(&project, ids) {
            using.push(name);
        }
    }
    Ok(using)
}

fn import(server: &Server, existing: &Layout, plan: Plan, mode: Mode) -> Result<()> {
    let merged = merge::merge(existing, plan.layout, mode);
    let saved = server.put_json("/api/layout", &merged.layout)?;
    if saved.status == 409 {
        bail!("The layout was changed in LEDPlayr while this was waiting. Run again to import.");
    }
    saved.expect::<Value>("save the layout")?;
    println!("\nSaved the layout.");

    // Audio first, so sequences can find theirs
    let mut failed = 0;
    for (name, path) in &plan.media {
        failed += upload(server, path, name)?;
    }
    for sequence in &plan.sequences {
        failed += upload(server, &sequence.path, &sequence.name)?;
    }

    if failed > 0 {
        bail!("{failed} file(s) couldn't be imported");
    }
    println!("\nEverything has been imported.");
    Ok(())
}

/// Returns 1 if it failed, so failures can be counted
fn upload(server: &Server, path: &Path, name: &str) -> Result<usize> {
    print!("Sending {name}... ");
    io::stdout().flush()?;
    let response = server.upload(path, name)?;
    if response.ok() {
        println!("done");
        Ok(0)
    } else {
        println!("failed: {}", response.error());
        Ok(1)
    }
}
