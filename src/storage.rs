use std::{
    fmt::Display,
    fs::OpenOptions,
    io::{Read, Write},
    path::Path,
};

use anyhow::{anyhow, Context, Result};
use rustix::path::Arg;

use crate::{
    config::Config,
    fseq,
    models::{Channels, Model},
};

pub enum StorageType {
    Sequences,
    Media,
    Other,
    Meshes,
    Projects,
}

impl Display for StorageType {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Sequences => f.write_str("sequences"),
            Self::Media => f.write_str("media"),
            Self::Meshes => f.write_str("meshes"),
            Self::Other => f.write_str("other"),
            Self::Projects => f.write_str("projects"),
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

    tracing::debug!("Creating 'other' directory");
    let other = path.join(StorageType::Other.to_string());
    std::fs::create_dir_all(other).context("Couldn't create 'other' directory")?;

    tracing::debug!("Creating 'meshes' directory");
    let other = path.join(StorageType::Meshes.to_string());
    std::fs::create_dir_all(other).context("Couldn't create 'meshes' directory")?;

    tracing::debug!("Creating 'projects' directory");
    let projects = path.join(StorageType::Projects.to_string());
    std::fs::create_dir_all(projects).context("Couldn't create 'projects' directory")?;

    Ok(())
}

pub fn get_dir(filename: &String) -> Option<StorageType> {
    let filepath = Path::new(&filename);
    let mime = mime_guess::from_path(filepath).first();

    match mime {
        Some(mime) => {
            if mime.type_() == mime_guess::mime::AUDIO {
                Some(StorageType::Media)
            } else {
                tracing::debug!("unknown mime: {mime}");
                None
            }
        }
        None => match filepath.extension() {
            Some(ext) => {
                if ext == "fseq" {
                    Some(StorageType::Sequences)
                } else {
                    tracing::debug!("unknown extension: {ext:?}");
                    None
                }
            }
            None => {
                tracing::debug!("missing file extension");
                None
            }
        },
    }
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

pub fn read_file(cfg: &Config, filename: &String, st: StorageType) -> Result<Option<Vec<u8>>> {
    let path = Path::new(&cfg.storage).join(st.to_string()).join(filename);

    match std::fs::read(&path) {
        Ok(data) => Ok(Some(data)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(anyhow!(e)),
    }
}

pub fn upload_file(cfg: &Config, filename: &String, st: StorageType, data: Vec<u8>) -> Result<()> {
    let path = Path::new(&cfg.storage).join(st.to_string()).join(filename);

    let mut f = OpenOptions::new()
        .write(true)
        .truncate(true)
        .create(true)
        .open(path)?;
    f.write_all(data.as_slice())?;

    Ok(())
}

pub fn read_sequence_meta(cfg: &Config, filename: &String) -> Result<Option<fseq::parser::FSeq>> {
    let path = Path::new(&cfg.storage)
        .join(StorageType::Sequences.to_string())
        .join(filename);

    if !path.exists() {
        return Ok(None);
    }

    let path = path.as_str()?;
    Ok(Some(*fseq::parser::parse(path)?))
}

pub fn del_file(cfg: &Config, filename: &String, st: StorageType) -> Result<()> {
    let path = Path::new(&cfg.storage).join(st.to_string()).join(filename);

    if !path.exists() {
        return Ok(());
    }

    std::fs::remove_file(path).map_err(|e| anyhow!(e))
}

pub fn read_outputs(cfg: &Config) -> Result<Channels> {
    let filename = Path::new(&cfg.storage)
        .join(StorageType::Other.to_string())
        .join("outputs.json");

    let mut file = std::fs::OpenOptions::new()
        .read(true)
        .open(filename)
        .context("Could not open file")?;

    let mut contents = String::new();
    file.read_to_string(&mut contents)
        .context("Could not read file")?;

    serde_json::from_str::<Channels>(&contents).map_err(|e| anyhow!(e))
}

pub fn read_models(cfg: &Config) -> Result<Vec<Model>> {
    let filename = Path::new(&cfg.storage)
        .join(StorageType::Other.to_string())
        .join("models.json");

    let mut file = std::fs::OpenOptions::new()
        .read(true)
        .open(filename)
        .context("Could not open file")?;

    let mut contents = String::new();
    file.read_to_string(&mut contents)
        .context("Could not read file")?;

    serde_json::from_str::<Vec<Model>>(&contents).map_err(|e| anyhow!(e))
}

pub fn output_exists(cfg: &Config) -> bool {
    Path::new(&cfg.storage)
        .join(StorageType::Other.to_string())
        .join("outputs.json")
        .exists()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn init_creates_projects_dir() {
        let tmp = tempfile::tempdir().expect("Couldn't create tempdir");

        let cfg = Config {
            database_url: ":memory:".into(),
            multicast: None,
            storage: tmp.path().to_string_lossy().to_string(),
            uuid: "test".into(),
            web: None,
            scheduler: None,
            buttons: None,
            bluetooth: None,
            log: None,
            audio: None,
        };

        init(&cfg).expect("init should succeed");

        assert!(tmp.path().join("projects").exists());
        assert!(tmp.path().join("sequences").exists());
        assert!(tmp.path().join("media").exists());
        assert!(tmp.path().join("other").exists());
        assert!(tmp.path().join("meshes").exists());
    }
}
