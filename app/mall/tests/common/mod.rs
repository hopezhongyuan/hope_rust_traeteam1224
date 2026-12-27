#![allow(dead_code)]

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::Value;

pub const BUYER_HOST: &str = "buyer.test";
pub const SUPPLIER_HOST: &str = "supplier.test";
pub const ADMIN_HOST: &str = "admin.test";

pub const CONFIG_KEYS: &[&str] = &[
    "MALL_BIND_ADDR",
    "MALL_BUYER_HOST",
    "MALL_SUPPLIER_HOST",
    "MALL_ADMIN_HOST",
    "MALL_ENV",
    "MALL_LOG_FORMAT",
    "MALL_DRAIN_TIMEOUT_SECS",
    "MALL_TASK_CONCURRENCY",
    "MALL_TASK_LEASE_SECS",
    "MALL_BUYER_TIMEOUT_SECS",
    "MALL_SUPPLIER_TIMEOUT_SECS",
    "MALL_ADMIN_TIMEOUT_SECS",
];

pub fn clean_command(args: &[&str]) -> Command {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_mall"));
    cmd.args(args);
    for key in CONFIG_KEYS {
        cmd.env_remove(key);
    }
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    cmd
}

pub struct TestServer {
    child: Child,
    addr: String,
    logs: Arc<Mutex<Vec<String>>>,
    stderr: Arc<Mutex<Vec<String>>>,
}

pub struct HttpResponse {
    pub status: u16,
    pub headers: HashMap<String, String>,
    pub body: String,
}

impl HttpResponse {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .get(&name.to_ascii_lowercase())
            .map(String::as_str)
    }

    pub fn json(&self) -> Value {
        serde_json::from_str(&self.body)
            .unwrap_or_else(|err| panic!("invalid json body {:?}: {err}", self.body))
    }
}

impl TestServer {
    pub fn start(extra_env: &[(&str, &str)]) -> Self {
        let mut cmd = clean_command(&["serve"]);
        cmd.env("MALL_ENV", "test")
            .env("MALL_LOG_FORMAT", "json")
            .env("MALL_BIND_ADDR", "127.0.0.1:0")
            .env("MALL_BUYER_HOST", BUYER_HOST)
            .env("MALL_SUPPLIER_HOST", SUPPLIER_HOST)
            .env("MALL_ADMIN_HOST", ADMIN_HOST)
            .env("MALL_DRAIN_TIMEOUT_SECS", "2");
        for (key, value) in extra_env {
            cmd.env(key, value);
        }

        let mut child = cmd.spawn().expect("spawn mall");
        let stdout = child.stdout.take().expect("stdout piped");
        let stderr = child.stderr.take().expect("stderr piped");
        let logs = Arc::new(Mutex::new(Vec::new()));
        let stderr_logs = Arc::new(Mutex::new(Vec::new()));
        let (tx, rx) = mpsc::channel::<String>();

        let stdout_logs = Arc::clone(&logs);
        thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                stdout_logs.lock().expect("stdout lock").push(line.clone());
                let _ = tx.send(line);
            }
        });

        let stderr_sink = Arc::clone(&stderr_logs);
        thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                stderr_sink.lock().expect("stderr lock").push(line);
            }
        });

        let addr = wait_for_listening(&rx, Duration::from_secs(20));
        Self {
            child,
            addr,
            logs,
            stderr: stderr_logs,
        }
    }

    pub fn addr(&self) -> &str {
        &self.addr
    }

    pub fn logs(&self) -> Vec<String> {
        self.logs.lock().expect("logs lock").clone()
    }

    pub fn stderr(&self) -> String {
        self.stderr.lock().expect("stderr lock").join("\n")
    }

    pub fn get(&self, path: &str, host: &str) -> HttpResponse {
        self.request("GET", path, Some(host), &[])
    }

    pub fn request(
        &self,
        method: &str,
        path: &str,
        host: Option<&str>,
        headers: &[(&str, &str)],
    ) -> HttpResponse {
        let mut stream = TcpStream::connect(&self.addr).expect("connect to mall");
        stream
            .set_read_timeout(Some(Duration::from_secs(5)))
            .expect("set read timeout");
        stream
            .set_write_timeout(Some(Duration::from_secs(5)))
            .expect("set write timeout");

        let mut req = format!("{method} {path} HTTP/1.1\r\n");
        if let Some(host) = host {
            req.push_str(&format!("Host: {host}\r\n"));
        }
        for (key, value) in headers {
            req.push_str(&format!("{key}: {value}\r\n"));
        }
        if method != "GET" && method != "HEAD" {
            req.push_str("Content-Length: 0\r\n");
        }
        req.push_str("Connection: close\r\n\r\n");
        stream
            .write_all(req.as_bytes())
            .expect("write request to mall");

        let mut raw = Vec::new();
        stream
            .read_to_end(&mut raw)
            .expect("read response from mall");
        parse_response(&raw)
    }

    pub fn send_sigterm(&self) {
        let status = Command::new("kill")
            .arg("-TERM")
            .arg(self.child.id().to_string())
            .status()
            .expect("run kill");
        assert!(status.success(), "kill -TERM failed");
    }

    pub fn wait_exit(&mut self, timeout: Duration) -> std::process::ExitStatus {
        let deadline = Instant::now() + timeout;
        loop {
            if let Some(status) = self.child.try_wait().expect("try_wait") {
                return status;
            }
            if Instant::now() >= deadline {
                panic!(
                    "mall did not exit within {timeout:?}; stderr: {}",
                    self.stderr()
                );
            }
            thread::sleep(Duration::from_millis(20));
        }
    }
}

impl Drop for TestServer {
    fn drop(&mut self) {
        if let Ok(None) = self.child.try_wait() {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
    }
}

fn wait_for_listening(rx: &Receiver<String>, timeout: Duration) -> String {
    let deadline = Instant::now() + timeout;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            panic!("timed out waiting for listening log line");
        }
        match rx.recv_timeout(remaining) {
            Ok(line) => {
                if let Ok(value) = serde_json::from_str::<Value>(&line) {
                    if value.get("message").and_then(Value::as_str) == Some("listening") {
                        if let Some(addr) = value.get("addr").and_then(Value::as_str) {
                            return addr.to_string();
                        }
                    }
                }
            }
            Err(_) => panic!("stdout closed before listening log line"),
        }
    }
}

fn parse_response(raw: &[u8]) -> HttpResponse {
    let text = String::from_utf8_lossy(raw);
    let (head, body) = text
        .split_once("\r\n\r\n")
        .unwrap_or_else(|| panic!("malformed HTTP response: {text:?}"));
    let mut lines = head.lines();
    let status_line = lines.next().expect("status line");
    let status = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|code| code.parse::<u16>().ok())
        .expect("status code");
    let mut headers = HashMap::new();
    for line in lines {
        if let Some((key, value)) = line.split_once(':') {
            headers.insert(key.trim().to_ascii_lowercase(), value.trim().to_string());
        }
    }
    HttpResponse {
        status,
        headers,
        body: body.to_string(),
    }
}
