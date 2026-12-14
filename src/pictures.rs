//! Pictures are kept in a folder each: `picture.json` describing the frames, the frames in
//! `frames-0.png` and on, and the file they were made from as `original.` and its extension.
//! A picture is replaced whole, so it's never seen half-written.

use std::{
    collections::HashMap,
    io::ErrorKind,
    path::{Path, PathBuf},
};

use anyhow::{Context, Result};
use tempfile::{NamedTempFile, TempDir};
use thiserror::Error;

use crate::{
    config::Config,
    models::Picture,
    storage::{self, StorageType},
};

/// Bigger than anything the lights need
const MAX_SIZE: u32 = 1024;

#[derive(Debug, Error, PartialEq)]
pub enum BadPicture {
    #[error("'{0}' isn't a valid name for a picture")]
    Name(String),
    #[error("'{0}' isn't part of a picture")]
    File(String),
    #[error("picture.json is missing")]
    NoDescription,
    #[error("picture.json isn't valid: {0}")]
    Description(String),
    #[error("the frames are missing {0}")]
    NoSheet(String),
    #[error("the original is missing")]
    NoOriginal,
}

fn folder(cfg: &Config) -> PathBuf {
    Path::new(&cfg.storage).join(StorageType::Pictures.to_string())
}

fn check_name(name: &str) -> Result<(), BadPicture> {
    if name.is_empty() || name.starts_with('.') || storage::check_filename(name).is_err() {
        return Err(BadPicture::Name(name.into()));
    }
    Ok(())
}

/// The files a picture can have
fn allowed(file: &str) -> bool {
    if file == "picture.json" {
        return true;
    }
    if let Some(n) = file
        .strip_prefix("frames-")
        .and_then(|f| f.strip_suffix(".png"))
    {
        return !n.is_empty() && n.chars().all(|c| c.is_ascii_digit());
    }
    file.strip_prefix("original.").is_some_and(|ext| {
        !ext.is_empty()
            && ext.len() <= 8
            && ext.chars().all(|c| c.is_ascii_alphanumeric())
            && !PAGE_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str())
    })
}

/// Extensions of pages and scripts, which no picture is made from. An original is
/// always downloaded rather than shown, so this is only a second line of defence.
const PAGE_EXTENSIONS: [&str; 7] = ["html", "htm", "xhtml", "xht", "xml", "js", "mjs"];

/// Whether a picture's file is its original
pub fn is_original(file: &str) -> bool {
    file.starts_with("original.")
}

pub fn list(cfg: &Config) -> Result<Vec<Picture>> {
    let mut pictures = Vec::new();
    for entry in std::fs::read_dir(folder(cfg))? {
        let entry = entry?;
        let Some(name) = entry.file_name().to_str().map(String::from) else {
            continue;
        };
        if name.starts_with('.') || !entry.file_type()?.is_dir() {
            continue;
        }
        match read(cfg, &name) {
            Ok(Some(picture)) => pictures.push(picture),
            Ok(None) => {}
            Err(e) => tracing::warn!("Skipping picture '{name}': {e:#}"),
        }
    }
    pictures.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(pictures)
}

pub fn read(cfg: &Config, name: &str) -> Result<Option<Picture>> {
    check_name(name)?;
    let path = folder(cfg).join(name).join("picture.json");
    let data = match std::fs::read(&path) {
        Ok(data) => data,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    let mut picture: Picture = serde_json::from_slice(&data)
        .with_context(|| format!("Couldn't read {}", path.display()))?;
    picture.name = name.into();
    Ok(Some(picture))
}

/// Where one of a picture's files is, if it's a file a picture can have
pub fn file_path(cfg: &Config, name: &str, file: &str) -> Result<PathBuf> {
    check_name(name)?;
    if !allowed(file) {
        return Err(BadPicture::File(file.into()).into());
    }
    Ok(folder(cfg).join(name).join(file))
}

/// The files a picture has, by name, or `None` if there's no such picture
pub fn files(cfg: &Config, name: &str) -> Result<Option<Vec<String>>> {
    check_name(name)?;
    let entries = match std::fs::read_dir(folder(cfg).join(name)) {
        Ok(entries) => entries,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    let mut files = Vec::new();
    for entry in entries {
        if let Some(file) = entry?.file_name().to_str() {
            if allowed(file) {
                files.push(file.to_string());
            }
        }
    }
    files.sort();
    Ok(Some(files))
}

/// The name of a picture's original, such as `original.gif`
pub fn original(cfg: &Config, name: &str) -> Result<Option<String>> {
    check_name(name)?;
    let dir = folder(cfg).join(name);
    let entries = match std::fs::read_dir(&dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    for entry in entries {
        if let Some(file) = entry?.file_name().to_str() {
            if is_original(file) {
                return Ok(Some(file.into()));
            }
        }
    }
    Ok(None)
}

/// Check the files make a whole picture, and return what it describes
pub fn check(name: &str, files: &HashMap<String, Vec<u8>>) -> Result<Picture, BadPicture> {
    check_name(name)?;
    if let Some(bad) = files.keys().find(|f| !allowed(f)) {
        return Err(BadPicture::File(bad.clone()));
    }
    let description = files.get("picture.json").ok_or(BadPicture::NoDescription)?;
    let mut picture: Picture =
        serde_json::from_slice(description).map_err(|e| BadPicture::Description(e.to_string()))?;
    picture.name = name.into();

    let invalid = |why: &str| Err(BadPicture::Description(why.into()));
    if picture.durations_ms.is_empty() {
        return invalid("it has no frames");
    }
    if !(1..=MAX_SIZE).contains(&picture.width) || !(1..=MAX_SIZE).contains(&picture.height) {
        return invalid("its frames are too big or empty");
    }
    if picture
        .frame_names
        .as_ref()
        .is_some_and(|names| names.len() != picture.durations_ms.len())
    {
        return invalid("it doesn't name every frame");
    }
    if picture.frames_per_sheet == 0
        || picture.columns == 0
        || picture.columns > picture.frames_per_sheet
    {
        return invalid("its frames aren't laid out properly");
    }
    let sheets = picture.sheets();
    for n in 0..sheets {
        let sheet = format!("frames-{n}.png");
        if !files.contains_key(&sheet) {
            return Err(BadPicture::NoSheet(sheet));
        }
    }
    if files.keys().any(|f| {
        f.strip_prefix("frames-")
            .and_then(|f| f.strip_suffix(".png"))
            .and_then(|n| n.parse::<usize>().ok())
            .is_some_and(|n| n >= sheets)
    }) {
        return invalid("it has more frames than it says");
    }
    match files.keys().filter(|f| is_original(f)).count() {
        1 => Ok(picture),
        0 => Err(BadPicture::NoOriginal),
        _ => Err(BadPicture::File("a second original".into())),
    }
}

/// Keep a picture, replacing any of the same name
pub fn save(cfg: &Config, name: &str, files: HashMap<String, Vec<u8>>) -> Result<Picture> {
    let picture = check(name, &files)?;
    let pictures = folder(cfg);
    let new = TempDir::with_prefix_in(".new-", &pictures).context("Couldn't save a picture")?;
    for (file, data) in &files {
        let mut temp = NamedTempFile::new_in(new.path())?;
        std::io::Write::write_all(&mut temp, data)?;
        storage::persist(temp, &new.path().join(file))?;
    }
    // Give the folder the permissions of any other
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(new.path(), std::fs::Permissions::from_mode(0o755))?;
    }

    let dest = pictures.join(name);
    let old = pictures.join(format!(".old-{name}"));
    if dest.exists() {
        let _ = std::fs::remove_dir_all(&old);
        std::fs::rename(&dest, &old).context("Couldn't replace a picture")?;
    }
    std::fs::rename(new.keep(), &dest).context("Couldn't save a picture")?;
    let _ = std::fs::remove_dir_all(&old);
    Ok(picture)
}

/// Delete a picture, saying whether it was there
pub fn delete(cfg: &Config, name: &str) -> Result<bool> {
    check_name(name)?;
    match std::fs::remove_dir_all(folder(cfg).join(name)) {
        Ok(()) => Ok(true),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(dir: &Path) -> Config {
        let cfg = Config {
            database_url: ":memory:".into(),
            storage: dir.to_string_lossy().to_string(),
            web: None,
            scheduler: None,
            buttons: None,
            receivers: None,
            bluetooth: None,
            log: None,
        };
        storage::init(&cfg).unwrap();
        cfg
    }

    fn description(frames: usize) -> Vec<u8> {
        serde_json::to_vec(&serde_json::json!({
            "width": 32, "height": 32, "durations_ms": vec![100; frames],
            "frames_per_sheet": 4, "columns": 2,
            "original_name": "santa.gif", "original_width": 320, "original_height": 320,
        }))
        .unwrap()
    }

    fn files(frames: usize, sheets: usize) -> HashMap<String, Vec<u8>> {
        let mut files = HashMap::from([
            ("picture.json".to_string(), description(frames)),
            ("original.gif".to_string(), b"GIF89a".to_vec()),
        ]);
        for n in 0..sheets {
            files.insert(format!("frames-{n}.png"), vec![n as u8]);
        }
        files
    }

    #[test]
    fn a_whole_picture_is_kept() {
        // Five frames, four to a sheet
        let picture = check("santa", &files(5, 2)).unwrap();
        assert_eq!(picture.name, "santa");
        assert_eq!(picture.sheets(), 2);
    }

    #[test]
    fn an_original_can_be_any_image_or_video_but_not_a_page() {
        for ext in ["gif", "png", "svg", "webp", "mp4", "zip", "bin"] {
            let mut picture = files(1, 1);
            picture.remove("original.gif");
            picture.insert(format!("original.{ext}"), vec![]);
            assert!(check("santa", &picture).is_ok(), "{ext}");
        }
        for ext in ["html", "HTM", "xhtml", "xml", "js"] {
            let mut page = files(1, 1);
            page.remove("original.gif");
            page.insert(format!("original.{ext}"), vec![]);
            assert_eq!(
                check("santa", &page).unwrap_err(),
                BadPicture::File(format!("original.{ext}")),
            );
        }
    }

    #[test]
    fn part_of_a_picture_isnt() {
        assert_eq!(
            check("santa", &files(5, 1)).unwrap_err(),
            BadPicture::NoSheet("frames-1.png".into())
        );
        assert!(matches!(
            check("santa", &files(4, 2)).unwrap_err(),
            BadPicture::Description(_)
        ));
        let mut no_original = files(1, 1);
        no_original.remove("original.gif");
        assert_eq!(
            check("santa", &no_original).unwrap_err(),
            BadPicture::NoOriginal
        );
        let mut no_description = files(1, 1);
        no_description.remove("picture.json");
        assert_eq!(
            check("santa", &no_description).unwrap_err(),
            BadPicture::NoDescription
        );
        let mut extra = files(1, 1);
        extra.insert("../evil".into(), vec![]);
        assert!(matches!(
            check("santa", &extra).unwrap_err(),
            BadPicture::File(_)
        ));
        for name in ["", ".hidden", "a/b", ".."] {
            assert_eq!(
                check(name, &files(1, 1)).unwrap_err(),
                BadPicture::Name(name.into())
            );
        }
    }

    #[test]
    fn frames_can_be_named() {
        let mut named = files(2, 1);
        let mut description: serde_json::Value =
            serde_json::from_slice(&named["picture.json"]).unwrap();
        description["frame_names"] = serde_json::json!(["Santa05_ai_eo", "Santa05_ai_ec"]);
        named.insert(
            "picture.json".into(),
            serde_json::to_vec(&description).unwrap(),
        );
        let picture = check("santa", &named).unwrap();
        assert_eq!(
            picture.frame_names.as_deref(),
            Some(&["Santa05_ai_eo".to_string(), "Santa05_ai_ec".to_string()][..])
        );

        description["frame_names"] = serde_json::json!(["Santa05_ai_eo"]);
        named.insert(
            "picture.json".into(),
            serde_json::to_vec(&description).unwrap(),
        );
        assert!(matches!(
            check("santa", &named).unwrap_err(),
            BadPicture::Description(_)
        ));

        // Pictures from before frames had names are unchanged
        assert_eq!(check("santa", &files(2, 1)).unwrap().frame_names, None);
    }

    #[test]
    fn pictures_are_saved_replaced_and_deleted() {
        let tmp = tempfile::tempdir().unwrap();
        let cfg = config(tmp.path());

        save(&cfg, "santa", files(5, 2)).unwrap();
        save(&cfg, "bluey", files(1, 1)).unwrap();
        let names: Vec<_> = list(&cfg).unwrap().into_iter().map(|p| p.name).collect();
        assert_eq!(names, ["bluey", "santa"]);
        assert_eq!(
            original(&cfg, "santa").unwrap().as_deref(),
            Some("original.gif")
        );
        let sheet = file_path(&cfg, "santa", "frames-1.png").unwrap();
        assert_eq!(std::fs::read(sheet).unwrap(), [1]);

        // Replaced whole: the second sheet goes with the old picture
        save(&cfg, "santa", files(1, 1)).unwrap();
        assert_eq!(read(&cfg, "santa").unwrap().unwrap().durations_ms.len(), 1);
        assert!(!file_path(&cfg, "santa", "frames-1.png").unwrap().exists());
        // Nothing left over from saving
        let hidden = std::fs::read_dir(folder(&cfg))
            .unwrap()
            .filter(|e| {
                e.as_ref()
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .starts_with('.')
            })
            .count();
        assert_eq!(hidden, 0);

        // A failed save leaves the old one
        assert!(save(&cfg, "santa", files(5, 1)).is_err());
        assert!(read(&cfg, "santa").unwrap().is_some());

        assert!(delete(&cfg, "santa").unwrap());
        assert!(read(&cfg, "santa").unwrap().is_none());
        assert!(!delete(&cfg, "santa").unwrap());
        assert!(file_path(&cfg, "bluey", "../layout.json").is_err());
    }
}
