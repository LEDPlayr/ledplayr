//! Keeps everything xLights sends, and answers what it reads back, as FPP would.
//!
//! Every request is recorded, so an upload can be replayed later without xLights.
//! Nothing here touches LEDPlayr.

use std::{
    fs::{self, File, OpenOptions},
    io::{BufRead, BufReader, Write},
    net::Ipv4Addr,
    path::{Path, PathBuf},
};

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// The name it appears as in xLights
pub const HOSTNAME: &str = "ledplayr-import";

const LOG: &str = "requests.jsonl";
const BODIES: &str = "bodies";
const CONFIG: &str = "config";
const UPLOADS: &str = "uploads";

pub const MODELS: &str = "models.json";
pub const OUTPUTS: &str = "outputs.json";
pub const DISPLAY_MAP: &str = "virtual_display_map";

pub struct Request<'a> {
    pub method: &'a str,
    /// The path and query
    pub uri: &'a str,
    pub headers: Vec<(String, String)>,
    pub body: &'a [u8],
}

impl Request<'_> {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(n, _)| n.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }
}

pub struct Reply {
    pub status: u16,
    pub content_type: &'static str,
    pub body: Vec<u8>,
}

/// One line of the recording
#[derive(Serialize, Deserialize)]
struct Logged {
    number: u32,
    method: String,
    uri: String,
    headers: Vec<(String, String)>,
    /// Where the body was saved, relative to the collection
    body: Option<String>,
    status: u16,
}

pub struct Collector {
    dir: PathBuf,
    count: u32,
    log: File,
}

impl Collector {
    /// Start collecting into a new directory
    pub fn new(dir: &Path) -> Result<Self> {
        if dir.exists() {
            bail!("{} already exists", dir.display());
        }
        for sub in [BODIES, CONFIG, UPLOADS] {
            fs::create_dir_all(dir.join(sub))
                .with_context(|| format!("Couldn't create {}", dir.display()))?;
        }
        let log = OpenOptions::new()
            .create_new(true)
            .append(true)
            .open(dir.join(LOG))?;
        Ok(Self {
            dir: dir.to_path_buf(),
            count: 0,
            log,
        })
    }

    /// Send a recording through again, as if xLights were uploading it to `into`
    pub fn replay(recording: &Path, into: &Path) -> Result<Self> {
        let log = File::open(recording.join(LOG))
            .with_context(|| format!("There's no recording in {}", recording.display()))?;
        let mut collector = Self::new(into)?;
        for line in BufReader::new(log).lines() {
            let logged: Logged = serde_json::from_str(&line?)?;
            let body = match &logged.body {
                Some(file) => fs::read(recording.join(file))?,
                None => Vec::new(),
            };
            collector.record(
                &Request {
                    method: &logged.method,
                    uri: &logged.uri,
                    headers: logged.headers,
                    body: &body,
                },
                None,
            )?;
        }
        Ok(collector)
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// Answer a request, and add it to the recording. `local_ip` is the address
    /// xLights reached this computer on.
    pub fn record(&mut self, request: &Request, local_ip: Option<Ipv4Addr>) -> Result<Reply> {
        self.count += 1;
        let number = self.count;

        let body = if request.body.is_empty() {
            None
        } else {
            let file = format!("{BODIES}/{number:05}");
            fs::write(self.dir.join(&file), request.body)?;
            Some(file)
        };

        let reply = self.handle(request, local_ip).unwrap_or_else(|e| Reply {
            status: 400,
            ..status_reply(Some(&e.to_string()))
        });

        let logged = Logged {
            number,
            method: request.method.to_string(),
            uri: request.uri.to_string(),
            headers: request.headers.clone(),
            body,
            status: reply.status,
        };
        writeln!(self.log, "{}", serde_json::to_string(&logged)?)?;
        Ok(reply)
    }

    fn handle(&self, request: &Request, local_ip: Option<Ipv4Addr>) -> Result<Reply> {
        let (path, query) = request.uri.split_once('?').unwrap_or((request.uri, ""));
        let config = |name| self.dir.join(CONFIG).join(name);

        Ok(match (request.method, path) {
            ("GET", "/api/system/info") => json_reply(&system_info(local_ip)),
            ("GET", "/api/models") => match fs::read(config(MODELS)) {
                // FPP gives back the list it was sent, without what it was wrapped in
                Ok(data) => {
                    let mut models: Value = serde_json::from_slice(&data)?;
                    json_reply(&models.get_mut("models").map(Value::take).unwrap_or(models))
                }
                Err(_) => not_found(),
            },
            ("POST", "/api/models") => {
                serde_json::from_slice::<Value>(request.body).context("The models aren't JSON")?;
                self.save(MODELS, request.body)?
            }
            ("GET", "/api/channel/output/universeOutputs") => {
                read_reply(&config(OUTPUTS), "application/json")
            }
            ("POST", "/api/channel/output/universeOutputs") => {
                serde_json::from_slice::<Value>(request.body).context("The outputs aren't JSON")?;
                self.save(OUTPUTS, request.body)?
            }
            ("GET", "/api/configfile/virtualdisplaymap") => {
                read_reply(&config(DISPLAY_MAP), "text/plain")
            }
            ("POST", "/api/configfile/virtualdisplaymap") => {
                self.save(DISPLAY_MAP, request.body)?
            }
            ("POST", "/jqupload.php" | "/api/upload") => {
                let content_type = request.header("content-type").unwrap_or_default();
                for (name, data) in multipart_files(content_type, request.body)? {
                    fs::write(self.dir.join(UPLOADS).join(name), data)?;
                }
                status_reply(None)
            }
            // Files are put in the right place as they arrive, so there's nothing to move
            ("GET", "/fppxml.php") => {
                let file = query_value(query, "file").unwrap_or_default();
                let uploaded = safe_name(&file).is_some_and(|f| self.upload(f).exists());
                if query_value(query, "command").as_deref() == Some("moveFile") && uploaded {
                    status_reply(None)
                } else {
                    not_found()
                }
            }
            ("GET", "/api/sequences") => {
                let names: Vec<_> = self
                    .uploads()?
                    .into_iter()
                    .filter(|n| n.ends_with(".fseq"))
                    .collect();
                json_reply(&names)
            }
            _ => not_found(),
        })
    }

    fn save(&self, name: &str, data: &[u8]) -> Result<Reply> {
        fs::write(self.dir.join(CONFIG).join(name), data)?;
        Ok(status_reply(None))
    }

    /// The names of every file uploaded so far
    pub fn uploads(&self) -> Result<Vec<String>> {
        let mut names = Vec::new();
        for entry in fs::read_dir(self.dir.join(UPLOADS))? {
            names.push(entry?.file_name().to_string_lossy().to_string());
        }
        names.sort();
        Ok(names)
    }

    /// Where an uploaded file was saved
    pub fn upload(&self, name: &str) -> PathBuf {
        self.dir.join(UPLOADS).join(name)
    }

    /// One of the files xLights sends with the layout, if it sent it
    pub fn config(&self, name: &str) -> Result<Option<Vec<u8>>> {
        let path = self.dir.join(CONFIG).join(name);
        if !path.exists() {
            return Ok(None);
        }
        Ok(Some(fs::read(path)?))
    }
}

fn json_reply(value: &impl Serialize) -> Reply {
    Reply {
        status: 200,
        content_type: "application/json",
        body: serde_json::to_vec(value).unwrap_or_default(),
    }
}

fn status_reply(error: Option<&str>) -> Reply {
    json_reply(&json!({
        "status": if error.is_some() { "error" } else { "ok" },
        "error": error,
    }))
}

fn not_found() -> Reply {
    Reply {
        status: 404,
        ..status_reply(Some("Not found"))
    }
}

fn read_reply(path: &Path, content_type: &'static str) -> Reply {
    match fs::read(path) {
        Ok(body) => Reply {
            status: 200,
            content_type,
            body,
        },
        Err(_) => not_found(),
    }
}

/// What LEDPlayr said about itself when it pretended to be FPP, which worked
fn system_info(local_ip: Option<Ipv4Addr>) -> Value {
    let ips: Vec<_> = local_ip.iter().map(Ipv4Addr::to_string).collect();
    // Plenty, so nothing is held back for lack of space
    let disk = json!({ "Free": 100_000_000_000u64, "Total": 200_000_000_000u64 });
    json!({
        "HostName": HOSTNAME,
        "HostDescription": "Moves a show into LEDPlayr",
        "Platform": "Linux",
        "Variant": "LEDPlayr",
        "SubPlatform": "",
        "backgroundColor": "",
        "Mode": "player",
        "Logo": "",
        "Version": "7.1",
        "Branch": "main",
        "multisync": false,
        "OSVersion": "",
        "OSRelease": "",
        "uuid": "",
        "Utilization": {
            "CPU": 0.0,
            "Memory": 0.0,
            "Uptime": "",
            "Disk": { "Media": disk, "Root": disk },
        },
        "Kernel": "",
        "LocalGitVersion": env!("CARGO_PKG_VERSION"),
        "RemoteGitVersion": "",
        "UpgradeSource": "",
        "IPs": ips,
        "typeId": 1,
    })
}

/// A file name, without any directories that came with it
fn safe_name(name: &str) -> Option<&str> {
    let name = name.rsplit(['/', '\\']).next()?;
    (!name.is_empty() && name != "." && name != "..").then_some(name)
}

fn query_value(query: &str, key: &str) -> Option<String> {
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        (decode(k) == key).then(|| decode(v))
    })
}

/// Undo the escaping in a query string
fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or_default();
                match u8::from_str_radix(hex, 16) {
                    Ok(b) => {
                        out.push(b);
                        i += 2;
                    }
                    Err(_) => out.push(b'%'),
                }
            }
            b => out.push(b),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

/// The files in a `multipart/form-data` body
fn multipart_files<'a>(content_type: &str, body: &'a [u8]) -> Result<Vec<(String, &'a [u8])>> {
    let boundary = content_type
        .split(';')
        .find_map(|p| p.trim().strip_prefix("boundary="))
        .context("The upload has no boundary")?
        .trim_matches('"');
    let delimiter = format!("--{boundary}");
    let between = format!("\r\n{delimiter}");
    let cut_short = || anyhow::anyhow!("The upload was cut short");

    let start = memchr::memmem::find(body, delimiter.as_bytes()).ok_or_else(cut_short)?;
    let mut rest = &body[start + delimiter.len()..];
    let mut files = Vec::new();
    while !rest.starts_with(b"--") {
        rest = rest.strip_prefix(b"\r\n").ok_or_else(cut_short)?;
        let headers_end = memchr::memmem::find(rest, b"\r\n\r\n").ok_or_else(cut_short)?;
        let headers = String::from_utf8_lossy(&rest[..headers_end]);
        let content = &rest[headers_end + 4..];
        let end = memchr::memmem::find(content, between.as_bytes()).ok_or_else(cut_short)?;

        if let Some(name) = upload_name(&headers) {
            match safe_name(&name) {
                Some(safe) => files.push((safe.to_string(), &content[..end])),
                None => bail!("'{name}' can't be used as a file name"),
            }
        }
        rest = &content[end + between.len()..];
    }
    Ok(files)
}

fn upload_name(headers: &str) -> Option<String> {
    let disposition = headers
        .lines()
        .find(|l| l.to_ascii_lowercase().starts_with("content-disposition:"))?;
    disposition.split(';').find_map(|part| {
        let value = part.trim().strip_prefix("filename=")?;
        Some(value.trim_matches('"').to_string())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request<'a>(method: &'a str, uri: &'a str, body: &'a [u8]) -> Request<'a> {
        Request {
            method,
            uri,
            headers: vec![],
            body,
        }
    }

    fn upload_body(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut body = Vec::new();
        for (name, data) in files {
            body.extend(b"--XyZ\r\nContent-Disposition: form-data; name=\"myfile\"; ");
            body.extend(format!("filename=\"{name}\"\r\n").as_bytes());
            body.extend(b"Content-Type: application/octet-stream\r\n\r\n");
            body.extend(*data);
            body.extend(b"\r\n");
        }
        body.extend(b"--XyZ--\r\n");
        body
    }

    #[test]
    fn finds_the_files_in_an_upload() {
        let body = upload_body(&[("a.fseq", b"one\r\ntwo"), ("dir/b.mp3", b"")]);
        let files = multipart_files("multipart/form-data; boundary=XyZ", &body).unwrap();
        assert_eq!(
            files,
            [
                ("a.fseq".to_string(), &b"one\r\ntwo"[..]),
                ("b.mp3".into(), b"")
            ]
        );
        assert!(multipart_files("multipart/form-data; boundary=XyZ", &body[..40]).is_err());
        let sneaky = upload_body(&[("..", b"")]);
        assert!(multipart_files("multipart/form-data; boundary=XyZ", &sneaky).is_err());
    }

    #[test]
    fn queries_are_unescaped() {
        let query = "command=moveFile&file=My%20Song+2.fseq";
        assert_eq!(query_value(query, "file").unwrap(), "My Song 2.fseq");
        assert_eq!(query_value("file=100%", "file").unwrap(), "100%");
        assert_eq!(query_value(query, "missing"), None);
    }

    #[test]
    fn gives_back_what_it_was_sent_and_replays_it() {
        let tmp = tempfile::tempdir().unwrap();
        let mut collector = Collector::new(&tmp.path().join("first")).unwrap();

        let models = br#"{"models":[{"Name":"Arch"}]}"#;
        let reply = collector
            .record(&request("GET", "/api/models", b""), None)
            .unwrap();
        assert_eq!(reply.status, 404);
        collector
            .record(&request("POST", "/api/models", models), None)
            .unwrap();
        let reply = collector
            .record(&request("GET", "/api/models", b""), None)
            .unwrap();
        assert_eq!(reply.body, br#"[{"Name":"Arch"}]"#);

        let body = upload_body(&[("Song.fseq", b"PSEQ")]);
        let upload = Request {
            headers: vec![(
                "Content-Type".into(),
                "multipart/form-data; boundary=XyZ".into(),
            )],
            ..request("POST", "/jqupload.php", &body)
        };
        assert_eq!(collector.record(&upload, None).unwrap().status, 200);
        let move_file = "/fppxml.php?command=moveFile&file=Song.fseq";
        let reply = collector
            .record(&request("GET", move_file, b""), None)
            .unwrap();
        assert_eq!(reply.status, 200);
        let reply = collector
            .record(&request("GET", "/api/sequences", b""), None)
            .unwrap();
        assert_eq!(reply.body, br#"["Song.fseq"]"#);

        let reply = collector
            .record(&request("POST", "/api/models", b"nope"), None)
            .unwrap();
        assert_eq!(reply.status, 400);
        let reply = collector
            .record(&request("GET", "/api/other", b""), None)
            .unwrap();
        assert_eq!(reply.status, 404);

        let again = Collector::replay(collector.dir(), &tmp.path().join("second")).unwrap();
        assert_eq!(again.config(MODELS).unwrap().unwrap(), models);
        assert_eq!(again.uploads().unwrap(), ["Song.fseq"]);
        let log = |c: &Collector| fs::read_to_string(c.dir().join(LOG)).unwrap();
        assert_eq!(log(&collector), log(&again));
    }

    #[test]
    fn says_where_to_find_it() {
        let info = system_info(Some(Ipv4Addr::new(192, 168, 1, 5)));
        assert_eq!(info["IPs"], json!(["192.168.1.5"]));
        assert_eq!(info["HostName"], HOSTNAME);
    }
}
