//! Talks to LEDPlayr's public API, over plain HTTP/1.1. The importer uses it, and so does
//! one LEDPlayr syncing with another.

use std::{
    fs::File,
    io::{self, Read, Write},
    net::{TcpStream, ToSocketAddrs},
    path::Path,
    time::Duration,
};

use anyhow::{bail, Context, Result};
use serde::{de::DeserializeOwned, Serialize};
use serde_json::Value;

pub struct Server {
    /// `host:port`
    address: String,
    /// How long to wait for an answer. Some, such as a sync's comparison, have to read
    /// every file first.
    timeout: Duration,
}

/// Long enough for a Pi on Wi-Fi, short enough not to hang on an address that's wrong
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);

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
            timeout: Duration::from_secs(600),
        })
    }

    /// Gives up waiting for an answer after `timeout`
    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }

    /// `host:port`
    pub fn address(&self) -> &str {
        &self.address
    }

    pub fn get(&self, path: &str) -> Result<Response> {
        self.request("GET", path, None, 0, |_| Ok(()))
    }

    pub fn put_json(&self, path: &str, value: &impl Serialize) -> Result<Response> {
        let body = serde_json::to_vec(value)?;
        self.request(
            "PUT",
            path,
            Some("application/json"),
            body.len() as u64,
            |stream| stream.write_all(&body),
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

        let mut length = 0;
        let mut sections = Vec::new();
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
            let size = match &part.body {
                Body::Bytes(b) => b.len() as u64,
                Body::File(f) => std::fs::metadata(f)
                    .with_context(|| format!("Couldn't read {f:?}"))?
                    .len(),
            };
            length += head.len() as u64 + size + 2;
            sections.push((head, part.body));
        }
        let tail = format!("--{BOUNDARY}--\r\n");
        length += tail.len() as u64;

        self.request(
            method,
            path,
            Some(&format!("multipart/form-data; boundary={BOUNDARY}")),
            length,
            |stream| {
                for (head, body) in sections {
                    stream.write_all(head.as_bytes())?;
                    match body {
                        Body::Bytes(b) => stream.write_all(&b)?,
                        Body::File(f) => {
                            io::copy(&mut File::open(f)?, stream)?;
                        }
                    }
                    stream.write_all(b"\r\n")?;
                }
                stream.write_all(tail.as_bytes())
            },
        )
    }

    fn request(
        &self,
        method: &str,
        path: &str,
        content_type: Option<&str>,
        length: u64,
        body: impl FnOnce(&mut TcpStream) -> io::Result<()>,
    ) -> Result<Response> {
        let fail = || format!("Couldn't reach LEDPlayr at {}", self.address);
        let mut stream = self.connect().with_context(fail)?;
        stream.set_read_timeout(Some(self.timeout))?;
        stream.set_write_timeout(Some(self.timeout))?;

        let mut head = format!(
            "{method} {path} HTTP/1.1\r\nHost: {}\r\nConnection: close\r\nContent-Length: {length}\r\n",
            self.address
        );
        if let Some(t) = content_type {
            head.push_str(&format!("Content-Type: {t}\r\n"));
        }
        head.push_str("\r\n");
        stream.write_all(head.as_bytes()).with_context(fail)?;
        body(&mut stream).with_context(fail)?;
        stream.flush()?;

        let mut reply = Vec::new();
        stream.read_to_end(&mut reply).with_context(fail)?;
        parse_response(&reply)
    }
}

impl Server {
    /// Tries each address the name stands for, giving up on each after a few seconds
    fn connect(&self) -> io::Result<TcpStream> {
        let mut last = io::Error::new(io::ErrorKind::NotFound, "The name wasn't found");
        for address in self.address.to_socket_addrs()? {
            match TcpStream::connect_timeout(&address, CONNECT_TIMEOUT) {
                Ok(stream) => return Ok(stream),
                Err(e) => last = e,
            }
        }
        Err(last)
    }
}

fn parse_response(reply: &[u8]) -> Result<Response> {
    let end =
        memchr::memmem::find(reply, b"\r\n\r\n").context("LEDPlayr's answer was cut short")?;
    let head = String::from_utf8_lossy(&reply[..end]);
    let mut lines = head.lines();
    let status = lines
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|s| s.parse().ok())
        .context("LEDPlayr's answer wasn't understood")?;
    let chunked = lines.any(|l| {
        let l = l.to_ascii_lowercase();
        l.starts_with("transfer-encoding:") && l.contains("chunked")
    });

    let rest = &reply[end + 4..];
    let body = if chunked {
        unchunk(rest)?
    } else {
        rest.to_vec()
    };
    Ok(Response { status, body })
}

fn unchunk(mut data: &[u8]) -> Result<Vec<u8>> {
    let mut body = Vec::new();
    loop {
        let line_end = memchr::memmem::find(data, b"\r\n").context("A chunk was cut short")?;
        let size_text = String::from_utf8_lossy(&data[..line_end]);
        let size_text = size_text.split(';').next().unwrap_or_default().trim();
        let size = usize::from_str_radix(size_text, 16).context("A chunk wasn't understood")?;
        if size == 0 {
            return Ok(body);
        }
        let chunk = data
            .get(line_end + 2..line_end + 2 + size)
            .context("A chunk was cut short")?;
        body.extend(chunk);
        data = data.get(line_end + 4 + size..).unwrap_or_default();
    }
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
    use super::*;

    #[test]
    fn reads_both_kinds_of_body() {
        let plain =
            parse_response(b"HTTP/1.1 409 Conflict\r\nContent-Length: 2\r\n\r\n{}").unwrap();
        assert_eq!((plain.status, plain.body.as_slice()), (409, &b"{}"[..]));

        let chunked = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n";
        assert_eq!(parse_response(chunked).unwrap().body, b"abcde");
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
