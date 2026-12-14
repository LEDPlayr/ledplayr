//! Talks to LEDPlayr's public API, over plain HTTP, using `ureq`. The importer uses it, and
//! so does one LEDPlayr syncing with another.

use std::{
    fs::File,
    io::{Cursor, Read, Write},
    path::Path,
    time::Duration,
};

use anyhow::{bail, Context, Result};
use serde::{de::DeserializeOwned, Serialize};
use serde_json::Value;
use ureq::{http, Agent, SendBody};

pub struct Server {
    /// `host:port`
    address: String,
    agent: Agent,
}

/// Long enough for a Pi on Wi-Fi, short enough not to hang on an address that's wrong
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);

/// How long to wait for an answer, unless told otherwise. Some, such as a sync's
/// comparison, have to read every file first.
const TIMEOUT: Duration = Duration::from_secs(600);

/// One part of a form
pub struct Part {
    name: String,
    filename: Option<String>,
    body: Body,
}

enum Body {
    Bytes(Vec<u8>),
    File(std::path::PathBuf),
}

impl Part {
    /// A file, read as it's sent
    pub fn file(name: &str, filename: &str, path: &Path) -> Self {
        Self {
            name: name.into(),
            filename: Some(filename.into()),
            body: Body::File(path.into()),
        }
    }

    /// A file that's already in memory
    pub fn bytes(name: &str, filename: &str, data: Vec<u8>) -> Self {
        Self {
            name: name.into(),
            filename: Some(filename.into()),
            body: Body::Bytes(data),
        }
    }

    /// A field that isn't a file
    pub fn text(name: &str, value: String) -> Self {
        Self {
            name: name.into(),
            filename: None,
            body: Body::Bytes(value.into_bytes()),
        }
    }
}

pub struct Response {
    pub status: u16,
    pub body: Vec<u8>,
}

impl Response {
    pub fn ok(&self) -> bool {
        (200..300).contains(&self.status)
    }

    pub fn json<T: DeserializeOwned>(&self) -> Result<T> {
        serde_json::from_slice(&self.body).context("LEDPlayr's answer wasn't understood")
    }

    /// The reason LEDPlayr gave for an error
    pub fn error(&self) -> String {
        serde_json::from_slice::<Value>(&self.body)
            .ok()
            .and_then(|v| v.get("error")?.as_str().map(String::from))
            .unwrap_or_else(|| format!("LEDPlayr answered {}", self.status))
    }

    /// The JSON body, or an error if there isn't one
    pub fn expect<T: DeserializeOwned>(self, what: &str) -> Result<T> {
        if !self.ok() {
            bail!("Couldn't {what}: {}", self.error());
        }
        self.json()
    }
}

fn agent(timeout: Duration) -> Agent {
    Agent::config_builder()
        .timeout_connect(Some(CONNECT_TIMEOUT))
        .timeout_global(Some(timeout))
        // Errors are answers too, with a reason in them
        .http_status_as_error(false)
        // LEDPlayr never redirects, and a redirect elsewhere shouldn't be followed
        .max_redirects(0)
        .build()
        .into()
}

impl Server {
    /// `url` is like `http://localhost:3000`
    pub fn new(url: &str) -> Result<Self> {
        let Some(rest) = url.strip_prefix("http://") else {
            bail!("The server's address must start with http://");
        };
        let host = rest.trim_end_matches('/');
        if host.is_empty() || host.contains('/') {
            bail!(
                "The server's address should only be a host and port, like http://localhost:3000"
            );
        }
        let address = if host
            .rsplit_once(':')
            .is_some_and(|(_, p)| p.parse::<u16>().is_ok())
        {
            host.to_string()
        } else {
            format!("{host}:80")
        };
        Ok(Self {
            address,
            agent: agent(TIMEOUT),
        })
    }

    /// Gives up waiting for an answer after `timeout`
    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.agent = agent(timeout);
        self
    }

    /// `host:port`
    pub fn address(&self) -> &str {
        &self.address
    }

    pub fn get(&self, path: &str) -> Result<Response> {
        self.request("GET", path, None, SendBody::none())
    }

    pub fn put_json(&self, path: &str, value: &impl Serialize) -> Result<Response> {
        let body = serde_json::to_vec(value)?;
        self.request(
            "PUT",
            path,
            Some("application/json"),
            SendBody::from_owned_reader(Cursor::new(body)),
        )
    }

    /// Send a file as `/api/upload` expects
    pub fn upload(&self, file: &Path, name: &str) -> Result<Response> {
        self.multipart(
            "POST",
            "/api/upload",
            vec![Part::file("myfile", name, file)],
        )
    }

    /// Send a form of several parts. Files are read as they're sent, so they can be
    /// large.
    pub fn multipart(&self, method: &str, path: &str, parts: Vec<Part>) -> Result<Response> {
        const BOUNDARY: &str = "ledplayr-client-8d1f0a2c";
        let quote = |s: &str| s.replace(['"', '\r', '\n'], "_");

        let mut form: Box<dyn Read> = Box::new(std::io::empty());
        for part in parts {
            let filename = part
                .filename
                .map(|f| format!("; filename=\"{}\"", quote(&f)))
                .unwrap_or_default();
            let head = format!(
                "--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"{}\"{filename}\r\n\
                 Content-Type: application/octet-stream\r\n\r\n",
                quote(&part.name)
            );
            let body: Box<dyn Read> = match part.body {
                Body::Bytes(b) => Box::new(Cursor::new(b)),
                Body::File(f) => {
                    Box::new(File::open(&f).with_context(|| format!("Couldn't read {f:?}"))?)
                }
            };
            form = Box::new(
                form.chain(Cursor::new(head))
                    .chain(body)
                    .chain(&b"\r\n"[..]),
            );
        }
        let form = form.chain(Cursor::new(format!("--{BOUNDARY}--\r\n")));

        self.request(
            method,
            path,
            Some(&format!("multipart/form-data; boundary={BOUNDARY}")),
            SendBody::from_owned_reader(form),
        )
    }

    /// Download a file into `to`, a piece at a time, so it's never all in memory
    pub fn download(&self, path: &str, to: &mut impl Write) -> Result<()> {
        let mut response = self.send("GET", path, None, SendBody::none())?;
        let status = response.status().as_u16();
        if !(200..300).contains(&status) {
            let body = read_all(&mut response, &self.address)?;
            bail!(
                "Couldn't download it: {}",
                Response { status, body }.error()
            );
        }
        std::io::copy(&mut response.body_mut().as_reader(), to)
            .with_context(|| format!("Couldn't download it from {}", self.address))?;
        Ok(())
    }

    fn request(
        &self,
        method: &str,
        path: &str,
        content_type: Option<&str>,
        body: SendBody<'static>,
    ) -> Result<Response> {
        let mut response = self.send(method, path, content_type, body)?;
        let status = response.status().as_u16();
        let body = read_all(&mut response, &self.address)?;
        Ok(Response { status, body })
    }

    fn send(
        &self,
        method: &str,
        path: &str,
        content_type: Option<&str>,
        body: SendBody<'static>,
    ) -> Result<http::Response<ureq::Body>> {
        let mut request = http::Request::builder()
            .method(method)
            .uri(format!("http://{}{path}", self.address));
        if let Some(t) = content_type {
            request = request.header(http::header::CONTENT_TYPE, t);
        }
        let request = request.body(body).context("The request wasn't valid")?;
        self.agent
            .run(request)
            .with_context(|| format!("Couldn't reach LEDPlayr at {}", self.address))
    }
}

/// The whole of a response's body. Large files should be downloaded with
/// `Server::download` instead.
fn read_all(response: &mut http::Response<ureq::Body>, address: &str) -> Result<Vec<u8>> {
    response
        .body_mut()
        .with_config()
        .limit(u64::MAX)
        .read_to_vec()
        .with_context(|| format!("Couldn't reach LEDPlayr at {address}"))
}

/// Escape a name so it can go in a path
pub fn escape(name: &str) -> String {
    name.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
        thread,
    };

    use super::*;

    /// Answers one request with `reply`, and returns what was asked
    fn serve_once(reply: &'static [u8]) -> (String, thread::JoinHandle<Vec<u8>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let handle = thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut request = Vec::new();
            let mut length = 0;
            let mut chunked = false;
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                request.extend(line.as_bytes());
                let lower = line.to_ascii_lowercase();
                if let Some(v) = lower.strip_prefix("content-length:") {
                    length = v.trim().parse().unwrap();
                }
                chunked |= lower.starts_with("transfer-encoding:") && lower.contains("chunked");
                if line == "\r\n" {
                    break;
                }
            }
            if chunked {
                loop {
                    let mut size = String::new();
                    reader.read_line(&mut size).unwrap();
                    let size = usize::from_str_radix(size.trim(), 16).unwrap();
                    let mut chunk = vec![0; size + 2];
                    reader.read_exact(&mut chunk).unwrap();
                    if size == 0 {
                        break;
                    }
                    request.extend(&chunk[..size]);
                }
            } else {
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                request.extend(body);
            }
            (&stream).write_all(reply).unwrap();
            request
        });
        (url, handle)
    }

    #[test]
    fn reads_both_kinds_of_body() {
        let (url, server) =
            serve_once(b"HTTP/1.1 409 Conflict\r\nContent-Length: 13\r\n\r\n{\"error\":\"x\"}");
        let reply = Server::new(&url).unwrap().get("/a").unwrap();
        server.join().unwrap();
        assert_eq!((reply.status, reply.error()), (409, "x".to_string()));

        let (url, server) = serve_once(
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n",
        );
        let reply = Server::new(&url).unwrap().get("/a").unwrap();
        server.join().unwrap();
        assert_eq!(reply.body, b"abcde");
    }

    #[test]
    fn downloads_into_a_file() {
        let (url, server) = serve_once(
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n",
        );
        let mut file = Vec::new();
        Server::new(&url)
            .unwrap()
            .download("/a", &mut file)
            .unwrap();
        server.join().unwrap();
        assert_eq!(file, b"abcde");

        let (url, server) =
            serve_once(b"HTTP/1.1 404 Not Found\r\nContent-Length: 13\r\n\r\n{\"error\":\"x\"}");
        let mut file = Vec::new();
        let e = Server::new(&url)
            .unwrap()
            .download("/a", &mut file)
            .unwrap_err();
        server.join().unwrap();
        assert_eq!(e.to_string(), "Couldn't download it: x");
        assert!(file.is_empty());
    }

    #[test]
    fn sends_forms() {
        let (url, server) = serve_once(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        let parts = vec![
            Part::text("name", "Song".into()),
            Part::bytes("file", "a\"b.txt", b"hello".to_vec()),
        ];
        let reply = Server::new(&url)
            .unwrap()
            .multipart("PUT", "/api/x", parts)
            .unwrap();
        let request = String::from_utf8(server.join().unwrap()).unwrap();
        assert!(reply.ok());
        assert!(request.starts_with("PUT /api/x HTTP/1.1\r\n"));
        assert!(request.contains("multipart/form-data; boundary=ledplayr-client-8d1f0a2c"));
        assert!(request
            .contains("name=\"name\"\r\nContent-Type: application/octet-stream\r\n\r\nSong\r\n"));
        assert!(request.contains("filename=\"a_b.txt\""));
        assert!(request.ends_with("hello\r\n--ledplayr-client-8d1f0a2c--\r\n"));
    }

    #[test]
    fn nothing_listening_is_an_error() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        drop(listener);
        let error = Server::new(&url).unwrap().get("/").err().unwrap();
        assert!(format!("{error:#}").starts_with("Couldn't reach LEDPlayr"));
    }

    #[test]
    fn addresses_need_a_port() {
        assert_eq!(Server::new("http://pi:3000/").unwrap().address, "pi:3000");
        assert_eq!(Server::new("http://pi").unwrap().address, "pi:80");
        assert!(Server::new("https://pi").is_err());
        assert!(Server::new("http://pi/api").is_err());
    }

    #[test]
    fn names_are_escaped() {
        assert_eq!(escape("My Show/2"), "My%20Show%2F2");
    }
}
