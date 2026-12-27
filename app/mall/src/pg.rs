//! 最小 PostgreSQL 前端/后端协议 v3 客户端（仅供 `mall migrate` 使用）。
//!
//! 覆盖：Unix socket 与 TCP 连接、StartupMessage、trust/peer（AuthenticationOk）与明文口令认证、
//! Simple Query（多语句迁移脚本）与 Extended Query（版本行参数化写入）、ErrorResponse 与
//! ReadyForQuery 处理、会话级 advisory lock 所需的普通查询。
//!
//! 不支持 MD5 与 SASL/SCRAM 认证：服务端要求这两种方式时明确报错，不静默降级。

use std::fmt;
use std::io::{self, Read, Write};
use std::net::TcpStream;
use std::os::unix::net::UnixStream;
use std::time::Duration;

const PROTOCOL_VERSION: i32 = 196_608;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectionConfig {
    pub host: String,
    pub port: u16,
    pub user: String,
    pub database: String,
    pub password: Option<String>,
    pub timeout: Duration,
}

#[derive(Debug)]
pub enum PgError {
    Io(io::Error),
    Protocol(String),
    Auth(String),
    Server {
        severity: String,
        code: String,
        message: String,
        detail: Option<String>,
    },
}

impl fmt::Display for PgError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(error) => write!(formatter, "io error: {error}"),
            Self::Protocol(message) => write!(formatter, "protocol error: {message}"),
            Self::Auth(message) => write!(formatter, "authentication error: {message}"),
            Self::Server {
                severity,
                code,
                message,
                detail,
            } => {
                write!(formatter, "{severity} {code}: {message}")?;
                if let Some(detail) = detail {
                    write!(formatter, " ({detail})")?;
                }
                Ok(())
            }
        }
    }
}

impl std::error::Error for PgError {}

impl From<io::Error> for PgError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct QueryResult {
    pub rows: Vec<Vec<Option<String>>>,
    pub tags: Vec<String>,
}

impl QueryResult {
    pub fn first_value(&self) -> Option<&str> {
        self.rows
            .first()
            .and_then(|row| row.first())
            .and_then(|value| value.as_deref())
    }
}

enum Stream {
    Unix(UnixStream),
    Tcp(TcpStream),
}

impl Read for Stream {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        match self {
            Self::Unix(stream) => stream.read(buf),
            Self::Tcp(stream) => stream.read(buf),
        }
    }
}

impl Write for Stream {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        match self {
            Self::Unix(stream) => stream.write(buf),
            Self::Tcp(stream) => stream.write(buf),
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        match self {
            Self::Unix(stream) => stream.flush(),
            Self::Tcp(stream) => stream.flush(),
        }
    }
}

pub struct Connection {
    stream: Stream,
}

impl Connection {
    pub fn connect(config: &ConnectionConfig) -> Result<Self, PgError> {
        let stream = open_stream(config)?;
        let mut connection = Self { stream };
        connection.startup(config)?;
        Ok(connection)
    }

    /// Simple Query：允许一次发送多条语句（迁移脚本），返回全部结果行。
    pub fn simple_query(&mut self, sql: &str) -> Result<QueryResult, PgError> {
        let mut body = sql.as_bytes().to_vec();
        body.push(0);
        self.write_message(b'Q', &body)?;
        self.collect_results()
    }

    /// Extended Query：Parse/Bind/Execute/Sync，参数以文本格式绑定，避免字符串拼接。
    pub fn query_params(&mut self, sql: &str, params: &[&str]) -> Result<QueryResult, PgError> {
        let param_count = i16::try_from(params.len())
            .map_err(|_| PgError::Protocol("too many query parameters".to_owned()))?;

        let mut parse = Vec::new();
        parse.push(0);
        parse.extend_from_slice(sql.as_bytes());
        parse.push(0);
        parse.extend_from_slice(&0i16.to_be_bytes());
        self.write_message(b'P', &parse)?;

        let mut bind = Vec::new();
        bind.push(0);
        bind.push(0);
        bind.extend_from_slice(&0i16.to_be_bytes());
        bind.extend_from_slice(&param_count.to_be_bytes());
        for param in params {
            if param.contains('\0') {
                return Err(PgError::Protocol("query parameter contains NUL".to_owned()));
            }
            let length = i32::try_from(param.len())
                .map_err(|_| PgError::Protocol("query parameter too large".to_owned()))?;
            bind.extend_from_slice(&length.to_be_bytes());
            bind.extend_from_slice(param.as_bytes());
        }
        bind.extend_from_slice(&0i16.to_be_bytes());
        self.write_message(b'B', &bind)?;

        let mut execute = Vec::new();
        execute.push(0);
        execute.extend_from_slice(&0i32.to_be_bytes());
        self.write_message(b'E', &execute)?;

        self.write_message(b'S', &[])?;
        self.collect_results()
    }

    pub fn terminate(mut self) -> Result<(), PgError> {
        self.write_message(b'X', &[])
    }

    fn startup(&mut self, config: &ConnectionConfig) -> Result<(), PgError> {
        let mut body = Vec::new();
        body.extend_from_slice(&PROTOCOL_VERSION.to_be_bytes());
        for (key, value) in [
            ("user", config.user.as_str()),
            ("database", config.database.as_str()),
            ("application_name", "mall-migrate"),
            ("client_encoding", "UTF8"),
        ] {
            body.extend_from_slice(key.as_bytes());
            body.push(0);
            body.extend_from_slice(value.as_bytes());
            body.push(0);
        }
        body.push(0);

        let length = i32::try_from(body.len() + 4)
            .map_err(|_| PgError::Protocol("startup message too large".to_owned()))?;
        self.stream.write_all(&length.to_be_bytes())?;
        self.stream.write_all(&body)?;
        self.stream.flush()?;

        loop {
            let (tag, payload) = self.read_message()?;
            match tag {
                b'R' => self.authenticate(&payload, config)?,
                b'S' | b'K' | b'N' => {}
                b'E' => return Err(server_error(&payload)),
                b'Z' => return Ok(()),
                other => {
                    return Err(PgError::Protocol(format!(
                        "unexpected message {:?} during startup",
                        other as char
                    )))
                }
            }
        }
    }

    fn authenticate(&mut self, payload: &[u8], config: &ConnectionConfig) -> Result<(), PgError> {
        let code = read_i32(payload, 0)?;
        match code {
            0 => Ok(()),
            3 => {
                let password = config.password.as_deref().ok_or_else(|| {
                    PgError::Auth("server requested a password but PGPASSWORD is unset".to_owned())
                })?;
                let mut body = password.as_bytes().to_vec();
                body.push(0);
                self.write_message(b'p', &body)
            }
            5 => Err(PgError::Auth(
                "md5 password authentication is not supported; use peer/trust or a cleartext password over a private socket".to_owned(),
            )),
            10..=12 => Err(PgError::Auth(
                "SASL/SCRAM authentication is not supported; use peer/trust or a cleartext password over a private socket".to_owned(),
            )),
            other => Err(PgError::Auth(format!(
                "unsupported authentication request {other}"
            ))),
        }
    }

    fn collect_results(&mut self) -> Result<QueryResult, PgError> {
        let mut result = QueryResult::default();
        let mut failure: Option<PgError> = None;
        loop {
            let (tag, payload) = self.read_message()?;
            match tag {
                b'D' => match parse_data_row(&payload) {
                    Ok(row) => result.rows.push(row),
                    Err(error) => failure = Some(error),
                },
                b'C' => {
                    let end = payload
                        .iter()
                        .position(|byte| *byte == 0)
                        .unwrap_or(payload.len());
                    result
                        .tags
                        .push(String::from_utf8_lossy(&payload[..end]).into_owned());
                }
                b'E' => {
                    if failure.is_none() {
                        failure = Some(server_error(&payload));
                    }
                }
                b'Z' => break,
                b'T' | b'1' | b'2' | b'n' | b's' | b'I' | b'N' | b'S' | b'A' => {}
                other => {
                    if failure.is_none() {
                        failure = Some(PgError::Protocol(format!(
                            "unexpected message {:?} in query response",
                            other as char
                        )));
                    }
                }
            }
        }
        match failure {
            Some(error) => Err(error),
            None => Ok(result),
        }
    }

    fn write_message(&mut self, tag: u8, body: &[u8]) -> Result<(), PgError> {
        let length = i32::try_from(body.len() + 4)
            .map_err(|_| PgError::Protocol("message too large".to_owned()))?;
        self.stream.write_all(&[tag])?;
        self.stream.write_all(&length.to_be_bytes())?;
        self.stream.write_all(body)?;
        self.stream.flush()?;
        Ok(())
    }

    fn read_message(&mut self) -> Result<(u8, Vec<u8>), PgError> {
        let mut header = [0u8; 5];
        self.stream.read_exact(&mut header)?;
        let tag = header[0];
        let length = i32::from_be_bytes([header[1], header[2], header[3], header[4]]);
        if length < 4 {
            return Err(PgError::Protocol(format!(
                "invalid message length {length} for tag {:?}",
                tag as char
            )));
        }
        let mut payload = vec![0u8; (length - 4) as usize];
        self.stream.read_exact(&mut payload)?;
        Ok((tag, payload))
    }
}

fn open_stream(config: &ConnectionConfig) -> Result<Stream, PgError> {
    let stream = if config.host.starts_with('/') {
        let path = format!(
            "{}/.s.PGSQL.{}",
            config.host.trim_end_matches('/'),
            config.port
        );
        Stream::Unix(UnixStream::connect(path)?)
    } else {
        Stream::Tcp(TcpStream::connect((config.host.as_str(), config.port))?)
    };
    match &stream {
        Stream::Unix(stream) => {
            stream.set_read_timeout(Some(config.timeout))?;
            stream.set_write_timeout(Some(config.timeout))?;
        }
        Stream::Tcp(stream) => {
            stream.set_read_timeout(Some(config.timeout))?;
            stream.set_write_timeout(Some(config.timeout))?;
        }
    }
    Ok(stream)
}

fn read_i32(payload: &[u8], offset: usize) -> Result<i32, PgError> {
    let bytes = payload
        .get(offset..offset + 4)
        .ok_or_else(|| PgError::Protocol("truncated message".to_owned()))?;
    Ok(i32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

fn parse_data_row(payload: &[u8]) -> Result<Vec<Option<String>>, PgError> {
    if payload.len() < 2 {
        return Err(PgError::Protocol("truncated data row".to_owned()));
    }
    let count = u16::from_be_bytes([payload[0], payload[1]]) as usize;
    let mut index = 2usize;
    let mut row = Vec::with_capacity(count);
    for _ in 0..count {
        let length = read_i32(payload, index)?;
        index += 4;
        if length < 0 {
            row.push(None);
            continue;
        }
        let length = length as usize;
        let end = index
            .checked_add(length)
            .filter(|end| *end <= payload.len())
            .ok_or_else(|| PgError::Protocol("truncated data row column".to_owned()))?;
        row.push(Some(
            String::from_utf8_lossy(&payload[index..end]).into_owned(),
        ));
        index = end;
    }
    Ok(row)
}

fn server_error(payload: &[u8]) -> PgError {
    let mut severity = String::new();
    let mut code = String::new();
    let mut message = String::new();
    let mut detail = None;
    let mut index = 0usize;
    while index < payload.len() {
        let field = payload[index];
        if field == 0 {
            break;
        }
        index += 1;
        let end = payload[index..]
            .iter()
            .position(|byte| *byte == 0)
            .map(|offset| index + offset)
            .unwrap_or(payload.len());
        let value = String::from_utf8_lossy(&payload[index..end]).into_owned();
        match field {
            b'S' => severity = value,
            b'C' => code = value,
            b'M' => message = value,
            b'D' => detail = Some(value),
            _ => {}
        }
        index = end + 1;
    }
    PgError::Server {
        severity,
        code,
        message,
        detail,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_data_rows_with_nulls() {
        let mut payload = Vec::new();
        payload.extend_from_slice(&2u16.to_be_bytes());
        payload.extend_from_slice(&1i32.to_be_bytes());
        payload.push(b'7');
        payload.extend_from_slice(&(-1i32).to_be_bytes());
        let row = parse_data_row(&payload).expect("valid row");
        assert_eq!(row, vec![Some("7".to_owned()), None]);
    }

    #[test]
    fn rejects_truncated_data_rows() {
        let payload = 2u16.to_be_bytes().to_vec();
        assert!(parse_data_row(&payload).is_err());
    }

    #[test]
    fn parses_error_response_fields() {
        let mut payload = Vec::new();
        for (field, value) in [
            (b'S', "ERROR"),
            (b'C', "42P01"),
            (b'M', "relation does not exist"),
            (b'D', "hint text"),
        ] {
            payload.push(field);
            payload.extend_from_slice(value.as_bytes());
            payload.push(0);
        }
        payload.push(0);
        match server_error(&payload) {
            PgError::Server {
                severity,
                code,
                message,
                detail,
            } => {
                assert_eq!(severity, "ERROR");
                assert_eq!(code, "42P01");
                assert_eq!(message, "relation does not exist");
                assert_eq!(detail.as_deref(), Some("hint text"));
            }
            other => panic!("unexpected error variant: {other:?}"),
        }
    }

    #[test]
    fn first_value_reads_first_column() {
        let result = QueryResult {
            rows: vec![vec![Some("t".to_owned()), None]],
            tags: vec!["SELECT 1".to_owned()],
        };
        assert_eq!(result.first_value(), Some("t"));
        assert_eq!(QueryResult::default().first_value(), None);
    }
}
