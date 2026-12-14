use std::{
    fmt::Display,
    io::{ErrorKind, Write},
    path::{Component, Path, PathBuf},
};

use anyhow::{Context, Result};
use ledplayr_layout::Layout;
use tempfile::NamedTempFile;
use thiserror::Error;

use crate::{config::Config, fseq};

/// Warn if this storage is from before LEDPlayr had its own layout
pub fn check_converted(cfg: &Config) {
    let old_models = Path::new(&cfg.storage).join("other").join("models.json");
    if old_models.exists() && !layout_path(cfg).exists() {
        tracing::warn!(
            "{} is from an earlier version and has no layout. \
             Convert it with ledplayr-import, then use the converted copy.",
            cfg.storage
        );
    }
}

/// A name that would put a file somewhere it shouldn't be
#[derive(Debug, Error)]
#[error("'{0}' isn't a valid filename")]
pub struct InvalidFilename(String);

#[derive(Debug, Clone, Copy)]
pub enum StorageType {
    Sequences,
    Media,
    Meshes,
    Projects,
    Pictures,
}

impl Display for StorageType {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Sequences => f.write_str("sequences"),
            Self::Media => f.write_str("media"),
            Self::Meshes => f.write_str("meshes"),
            Self::Projects => f.write_str("projects"),
            Self::Pictures => f.write_str("pictures"),
        }
    }
}

pub fn init(cfg: &Config) -> Result<()> {
    let path = Path::new(&cfg.storage);

    tracing::debug!("Creating 'sequences' directory");
    let sequence = path.join(StorageType::Sequences.to_string());
    std::fs::create_dir_all(sequence).context("Couldn't create 'sequences' directory")?;

    tracing::debug!("Creating 'media' directory");
    let media = path.join(StorageType::Media.to_string());
    std::fs::create_dir_all(media).context("Couldn't create 'media' directory")?;

    tracing::debug!("Creating 'meshes' directory");
    let meshes = path.join(StorageType::Meshes.to_string());
    std::fs::create_dir_all(meshes).context("Couldn't create 'meshes' directory")?;

    tracing::debug!("Creating 'projects' directory");
    let projects = path.join(StorageType::Projects.to_string());
    std::fs::create_dir_all(projects).context("Couldn't create 'projects' directory")?;

    tracing::debug!("Creating 'pictures' directory");
    let pictures = path.join(StorageType::Pictures.to_string());
    std::fs::create_dir_all(pictures).context("Couldn't create 'pictures' directory")?;

    Ok(())
}

pub fn get_dir(filename: &str) -> Option<StorageType> {
    let mime = mime_guess::from_path(filename).first();
    if mime.is_some_and(|m| m.type_() == mime_guess::mime::AUDIO) {
        return Some(StorageType::Media);
    }

    match Path::new(filename).extension() {
        Some(ext) if ext == "fseq" => Some(StorageType::Sequences),
        // A 3D model of the house
        Some(ext) if ext == "glb" || ext == "gltf" => Some(StorageType::Meshes),
        ext => {
            tracing::debug!("unknown extension: {ext:?}");
            None
        }
    }
}

/// Check that a name from a request is only a name, and not a path
pub fn check_filename(filename: &str) -> Result<(), InvalidFilename> {
    let mut components = Path::new(filename).components();
    match (components.next(), components.next()) {
        (Some(Component::Normal(name)), None) if name == filename => Ok(()),
        _ => Err(InvalidFilename(filename.into())),
    }
}

pub fn file_path(cfg: &Config, filename: &str, st: StorageType) -> Result<PathBuf> {
    check_filename(filename)?;
    Ok(Path::new(&cfg.storage).join(st.to_string()).join(filename))
}

pub fn list_files(cfg: &Config, st: StorageType) -> Result<Vec<String>> {
    let path = Path::new(&cfg.storage).join(st.to_string());

    let mut files = Vec::new();
    for entry in std::fs::read_dir(&path)? {
        let entry = entry?;
        if entry.file_type()?.is_file() {
            if let Some(name) = entry.file_name().to_str() {
                files.push(name.to_string());
            }
        }
    }

    Ok(files)
}

pub fn read_file(cfg: &Config, filename: &str, st: StorageType) -> Result<Option<Vec<u8>>> {
    match std::fs::read(file_path(cfg, filename, st)?) {
        Ok(data) => Ok(Some(data)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// Start a file that only appears in storage once it's passed to `keep_file`
pub fn new_file(cfg: &Config) -> Result<NamedTempFile> {
    NamedTempFile::new_in(&cfg.storage).context("Couldn't create a file")
}

pub fn keep_file(cfg: &Config, file: NamedTempFile, filename: &str, st: StorageType) -> Result<()> {
    persist(file, &file_path(cfg, filename, st)?)
}

pub fn write_file(cfg: &Config, filename: &str, st: StorageType, data: &[u8]) -> Result<()> {
    let mut file = new_file(cfg)?;
    file.write_all(data)?;
    keep_file(cfg, file, filename, st)
}

/// Replace whatever is at `path` in one step, so a power cut can't leave half a file
pub(crate) fn persist(file: NamedTempFile, path: &Path) -> Result<()> {
    use std::os::unix::fs::PermissionsExt;

    // Temporary files are private, but these are as public as any other
    file.as_file()
        .set_permissions(std::fs::Permissions::from_mode(0o644))?;
    file.as_file().sync_all()?;
    file.persist(path)
        .with_context(|| format!("Couldn't save {}", path.display()))?;
    Ok(())
}

pub fn read_sequence(cfg: &Config, filename: &str) -> Result<Option<fseq::parser::FSeq>> {
    let path = file_path(cfg, filename, StorageType::Sequences)?;
    if !path.exists() {
        return Ok(None);
    }

    Ok(Some(fseq::parser::parse(&path)?))
}

/// Delete a stored file, saying whether it was there
pub fn del_file(cfg: &Config, filename: &str, st: StorageType) -> Result<bool> {
    match std::fs::remove_file(file_path(cfg, filename, st)?) {
        Ok(()) => Ok(true),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e.into()),
    }
}

pub fn layout_path(cfg: &Config) -> PathBuf {
    Path::new(&cfg.storage).join("layout.json")
}

/// Read the layout, or `None` if there isn't one yet
pub fn read_layout(cfg: &Config) -> Result<Option<Layout>> {
    let data = match std::fs::read(layout_path(cfg)) {
        Ok(data) => data,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e).context("Couldn't read the layout"),
    };

    let layout: Layout = serde_json::from_slice(&data).context("Couldn't understand the layout")?;
    layout.validate()?;
    Ok(Some(layout))
}

pub fn write_layout(cfg: &Config, layout: &Layout) -> Result<()> {
    let mut file = new_file(cfg)?;
    file.write_all(&serde_json::to_vec(layout)?)?;
    persist(file, &layout_path(cfg))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn init_creates_projects_dir() {
        let tmp = tempfile::tempdir().expect("Couldn't create tempdir");

        let cfg = Config {
            database_url: ":memory:".into(),
            storage: tmp.path().to_string_lossy().to_string(),
            web: None,
            scheduler: None,
            buttons: None,
            receivers: None,
            bluetooth: None,
            log: None,
        };

        init(&cfg).expect("init should succeed");

        assert!(tmp.path().join("projects").exists());
        assert!(tmp.path().join("sequences").exists());
        assert!(tmp.path().join("media").exists());
        assert!(tmp.path().join("meshes").exists());
    }

    #[test]
    fn filenames_cant_escape_storage() {
        for name in ["song.mp3", "My Song (1).mp3", "..mp3"] {
            assert!(check_filename(name).is_ok(), "{name}");
        }
        for name in [
            "",
            ".",
            "..",
            "/etc/passwd",
            "../db.sqlite",
            "a/b",
            "a/",
            "./a",
        ] {
            assert!(check_filename(name).is_err(), "{name}");
        }
    }
}
