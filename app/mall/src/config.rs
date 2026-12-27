use std::fmt;
use std::net::SocketAddr;
use std::time::Duration;

const DEFAULT_DRAIN_TIMEOUT_SECS: u64 = 30;
const DEFAULT_TASK_CONCURRENCY: usize = 4;
const DEFAULT_TASK_LEASE_SECS: u64 = 60;
const DEFAULT_BUYER_TIMEOUT_SECS: u64 = 10;
const DEFAULT_SUPPLIER_TIMEOUT_SECS: u64 = 15;
const DEFAULT_ADMIN_TIMEOUT_SECS: u64 = 15;

const HOST_REASON: &str = "must be a valid hostname without scheme, port or path";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Environment {
    Development,
    Test,
    Production,
}

impl Environment {
    fn parse(raw: &str) -> Result<Self, &'static str> {
        match raw {
            "development" => Ok(Self::Development),
            "test" => Ok(Self::Test),
            "production" => Ok(Self::Production),
            _ => Err("must be one of development|test|production"),
        }
    }
}

impl fmt::Display for Environment {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        let value = match self {
            Self::Development => "development",
            Self::Test => "test",
            Self::Production => "production",
        };
        formatter.write_str(value)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LogFormat {
    Json,
    Pretty,
}

impl LogFormat {
    fn parse(raw: &str) -> Result<Self, &'static str> {
        match raw {
            "json" => Ok(Self::Json),
            "pretty" => Ok(Self::Pretty),
            _ => Err("must be one of json|pretty"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DomainTimeouts {
    pub buyer: Duration,
    pub supplier: Duration,
    pub admin: Duration,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Config {
    pub environment: Environment,
    pub bind_addr: SocketAddr,
    pub buyer_host: String,
    pub supplier_host: String,
    pub admin_host: String,
    pub log_format: LogFormat,
    pub drain_timeout: Duration,
    pub task_concurrency: usize,
    pub task_lease_ttl: Duration,
    pub domain_timeouts: DomainTimeouts,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConfigError {
    Missing {
        key: &'static str,
    },
    Invalid {
        key: &'static str,
        reason: &'static str,
    },
}

impl ConfigError {
    #[cfg(test)]
    fn key(&self) -> &'static str {
        match self {
            Self::Missing { key } | Self::Invalid { key, .. } => key,
        }
    }
}

impl fmt::Display for ConfigError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Missing { key } => write!(formatter, "missing required key {key}"),
            Self::Invalid { key, reason } => write!(formatter, "invalid key {key}: {reason}"),
        }
    }
}

impl std::error::Error for ConfigError {}

impl Config {
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    pub fn from_lookup<F>(lookup: F) -> Result<Self, ConfigError>
    where
        F: Fn(&str) -> Option<String>,
    {
        let bind_addr = required_parsed(&lookup, "MALL_BIND_ADDR", parse_socket_addr)?;
        let buyer_host = required_parsed(&lookup, "MALL_BUYER_HOST", parse_host)?;
        let supplier_host = required_parsed(&lookup, "MALL_SUPPLIER_HOST", parse_host)?;
        let admin_host = required_parsed(&lookup, "MALL_ADMIN_HOST", parse_host)?;

        if supplier_host == buyer_host {
            return Err(ConfigError::Invalid {
                key: "MALL_SUPPLIER_HOST",
                reason: "must differ from MALL_BUYER_HOST",
            });
        }
        if admin_host == buyer_host || admin_host == supplier_host {
            return Err(ConfigError::Invalid {
                key: "MALL_ADMIN_HOST",
                reason: "must differ from the other host keys",
            });
        }

        let environment = optional_parsed(&lookup, "MALL_ENV", Environment::Development, |raw| {
            Environment::parse(raw)
        })?;
        let log_format = optional_parsed(&lookup, "MALL_LOG_FORMAT", LogFormat::Json, |raw| {
            LogFormat::parse(raw)
        })?;
        let drain_timeout_secs = optional_parsed(
            &lookup,
            "MALL_DRAIN_TIMEOUT_SECS",
            DEFAULT_DRAIN_TIMEOUT_SECS,
            |raw| parse_bounded_u64(raw, 1, 300, "must be an integer between 1 and 300"),
        )?;
        let task_concurrency = optional_parsed(
            &lookup,
            "MALL_TASK_CONCURRENCY",
            DEFAULT_TASK_CONCURRENCY,
            |raw| parse_bounded_usize(raw, 1, 64, "must be an integer between 1 and 64"),
        )?;
        let task_lease_secs = optional_parsed(
            &lookup,
            "MALL_TASK_LEASE_SECS",
            DEFAULT_TASK_LEASE_SECS,
            |raw| parse_bounded_u64(raw, 1, 3600, "must be an integer between 1 and 3600"),
        )?;
        let buyer_timeout_secs = optional_parsed(
            &lookup,
            "MALL_BUYER_TIMEOUT_SECS",
            DEFAULT_BUYER_TIMEOUT_SECS,
            |raw| parse_bounded_u64(raw, 1, 120, "must be an integer between 1 and 120"),
        )?;
        let supplier_timeout_secs = optional_parsed(
            &lookup,
            "MALL_SUPPLIER_TIMEOUT_SECS",
            DEFAULT_SUPPLIER_TIMEOUT_SECS,
            |raw| parse_bounded_u64(raw, 1, 120, "must be an integer between 1 and 120"),
        )?;
        let admin_timeout_secs = optional_parsed(
            &lookup,
            "MALL_ADMIN_TIMEOUT_SECS",
            DEFAULT_ADMIN_TIMEOUT_SECS,
            |raw| parse_bounded_u64(raw, 1, 120, "must be an integer between 1 and 120"),
        )?;

        Ok(Self {
            environment,
            bind_addr,
            buyer_host,
            supplier_host,
            admin_host,
            log_format,
            drain_timeout: Duration::from_secs(drain_timeout_secs),
            task_concurrency,
            task_lease_ttl: Duration::from_secs(task_lease_secs),
            domain_timeouts: DomainTimeouts {
                buyer: Duration::from_secs(buyer_timeout_secs),
                supplier: Duration::from_secs(supplier_timeout_secs),
                admin: Duration::from_secs(admin_timeout_secs),
            },
        })
    }
}

fn required_parsed<F, T, P>(lookup: &F, key: &'static str, parse: P) -> Result<T, ConfigError>
where
    F: Fn(&str) -> Option<String>,
    P: Fn(&str) -> Result<T, &'static str>,
{
    match lookup(key) {
        Some(raw) if !raw.trim().is_empty() => {
            parse(&raw).map_err(|reason| ConfigError::Invalid { key, reason })
        }
        _ => Err(ConfigError::Missing { key }),
    }
}

fn optional_parsed<F, T, P>(
    lookup: &F,
    key: &'static str,
    default: T,
    parse: P,
) -> Result<T, ConfigError>
where
    F: Fn(&str) -> Option<String>,
    P: Fn(&str) -> Result<T, &'static str>,
{
    match lookup(key) {
        None => Ok(default),
        Some(raw) => {
            if raw.is_empty() {
                return Err(ConfigError::Invalid {
                    key,
                    reason: "must not be empty",
                });
            }
            parse(&raw).map_err(|reason| ConfigError::Invalid { key, reason })
        }
    }
}

fn parse_socket_addr(raw: &str) -> Result<SocketAddr, &'static str> {
    raw.parse::<SocketAddr>()
        .map_err(|_| "must be a valid socket address such as 127.0.0.1:8080")
}

fn parse_host(raw: &str) -> Result<String, &'static str> {
    if raw.is_empty() || raw.len() > 253 {
        return Err(HOST_REASON);
    }
    if raw
        .bytes()
        .any(|byte| byte.is_ascii_whitespace() || byte.is_ascii_control())
    {
        return Err(HOST_REASON);
    }
    if raw.contains("://")
        || raw.contains('/')
        || raw.contains(':')
        || raw.contains('?')
        || raw.contains('#')
        || raw.contains('@')
    {
        return Err(HOST_REASON);
    }
    let lowered = raw.to_ascii_lowercase();
    for label in lowered.split('.') {
        if label.is_empty() || label.len() > 63 {
            return Err(HOST_REASON);
        }
        let bytes = label.as_bytes();
        if bytes.first() == Some(&b'-') || bytes.last() == Some(&b'-') {
            return Err(HOST_REASON);
        }
        if !bytes
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || *byte == b'-')
        {
            return Err(HOST_REASON);
        }
    }
    Ok(lowered)
}

fn parse_bounded_u64(
    raw: &str,
    min: u64,
    max: u64,
    reason: &'static str,
) -> Result<u64, &'static str> {
    let value = raw.parse::<u64>().map_err(|_| reason)?;
    if value < min || value > max {
        return Err(reason);
    }
    Ok(value)
}

fn parse_bounded_usize(
    raw: &str,
    min: usize,
    max: usize,
    reason: &'static str,
) -> Result<usize, &'static str> {
    let value = raw.parse::<usize>().map_err(|_| reason)?;
    if value < min || value > max {
        return Err(reason);
    }
    Ok(value)
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;

    fn base_map() -> HashMap<String, String> {
        [
            ("MALL_BIND_ADDR", "127.0.0.1:8080"),
            ("MALL_BUYER_HOST", "Buyer.Example.Test"),
            ("MALL_SUPPLIER_HOST", "supplier.example.test"),
            ("MALL_ADMIN_HOST", "admin.example.test"),
        ]
        .into_iter()
        .map(|(key, value)| (key.to_owned(), value.to_owned()))
        .collect()
    }

    fn load(map: &HashMap<String, String>) -> Result<Config, ConfigError> {
        Config::from_lookup(|key| map.get(key).cloned())
    }

    #[test]
    fn loads_required_values_and_defaults() {
        let config = load(&base_map()).expect("valid config");
        assert_eq!(config.environment, Environment::Development);
        assert_eq!(config.log_format, LogFormat::Json);
        assert_eq!(config.bind_addr, "127.0.0.1:8080".parse().unwrap());
        assert_eq!(config.buyer_host, "buyer.example.test");
        assert_eq!(config.supplier_host, "supplier.example.test");
        assert_eq!(config.admin_host, "admin.example.test");
        assert_eq!(config.drain_timeout, Duration::from_secs(30));
        assert_eq!(config.task_concurrency, 4);
        assert_eq!(config.task_lease_ttl, Duration::from_secs(60));
        assert_eq!(config.domain_timeouts.buyer, Duration::from_secs(10));
        assert_eq!(config.domain_timeouts.supplier, Duration::from_secs(15));
        assert_eq!(config.domain_timeouts.admin, Duration::from_secs(15));
    }

    #[test]
    fn missing_required_key_reports_exact_key() {
        for key in [
            "MALL_BIND_ADDR",
            "MALL_BUYER_HOST",
            "MALL_SUPPLIER_HOST",
            "MALL_ADMIN_HOST",
        ] {
            let mut map = base_map();
            map.remove(key);
            let error = load(&map).expect_err("missing key must fail");
            assert_eq!(
                error,
                ConfigError::Missing { key },
                "unexpected error for {key}"
            );
            assert!(error.to_string().contains(key));
        }
    }

    #[test]
    fn invalid_values_report_key_without_echoing_value() {
        let mut map = base_map();
        map.insert(
            "MALL_BIND_ADDR".to_owned(),
            "not-a-socket-secret".to_owned(),
        );
        let error = load(&map).expect_err("invalid socket must fail");
        assert_eq!(error.key(), "MALL_BIND_ADDR");
        assert!(!error.to_string().contains("not-a-socket-secret"));

        let mut map = base_map();
        map.insert(
            "MALL_BUYER_HOST".to_owned(),
            "https://buyer.test/path".to_owned(),
        );
        let error = load(&map).expect_err("invalid host must fail");
        assert_eq!(error.key(), "MALL_BUYER_HOST");
        assert!(!error.to_string().contains("https://"));

        let mut map = base_map();
        map.insert("MALL_DRAIN_TIMEOUT_SECS".to_owned(), "999".to_owned());
        let error = load(&map).expect_err("out-of-range timeout must fail");
        assert_eq!(error.key(), "MALL_DRAIN_TIMEOUT_SECS");
    }

    #[test]
    fn rejects_duplicate_hosts() {
        let mut map = base_map();
        map.insert(
            "MALL_SUPPLIER_HOST".to_owned(),
            "buyer.example.test".to_owned(),
        );
        let error = load(&map).expect_err("duplicate buyer/supplier host must fail");
        assert_eq!(error.key(), "MALL_SUPPLIER_HOST");

        let mut map = base_map();
        map.insert(
            "MALL_ADMIN_HOST".to_owned(),
            "supplier.example.test".to_owned(),
        );
        let error = load(&map).expect_err("duplicate supplier/admin host must fail");
        assert_eq!(error.key(), "MALL_ADMIN_HOST");
    }

    #[test]
    fn rejects_invalid_optional_values() {
        let mut map = base_map();
        map.insert("MALL_ENV".to_owned(), "staging".to_owned());
        let error = load(&map).expect_err("unknown env must fail");
        assert_eq!(error.key(), "MALL_ENV");

        let mut map = base_map();
        map.insert("MALL_LOG_FORMAT".to_owned(), "xml".to_owned());
        let error = load(&map).expect_err("unknown log format must fail");
        assert_eq!(error.key(), "MALL_LOG_FORMAT");

        let mut map = base_map();
        map.insert("MALL_TASK_CONCURRENCY".to_owned(), "0".to_owned());
        let error = load(&map).expect_err("zero concurrency must fail");
        assert_eq!(error.key(), "MALL_TASK_CONCURRENCY");

        let mut map = base_map();
        map.insert("MALL_TASK_LEASE_SECS".to_owned(), String::new());
        let error = load(&map).expect_err("empty optional value must fail");
        assert_eq!(error.key(), "MALL_TASK_LEASE_SECS");
    }

    #[test]
    fn accepts_explicit_optional_values() {
        let mut map = base_map();
        map.insert("MALL_ENV".to_owned(), "production".to_owned());
        map.insert("MALL_LOG_FORMAT".to_owned(), "pretty".to_owned());
        map.insert("MALL_DRAIN_TIMEOUT_SECS".to_owned(), "5".to_owned());
        map.insert("MALL_TASK_CONCURRENCY".to_owned(), "8".to_owned());
        map.insert("MALL_TASK_LEASE_SECS".to_owned(), "90".to_owned());
        map.insert("MALL_BUYER_TIMEOUT_SECS".to_owned(), "3".to_owned());
        map.insert("MALL_SUPPLIER_TIMEOUT_SECS".to_owned(), "4".to_owned());
        map.insert("MALL_ADMIN_TIMEOUT_SECS".to_owned(), "5".to_owned());
        let config = load(&map).expect("valid explicit config");
        assert_eq!(config.environment, Environment::Production);
        assert_eq!(config.log_format, LogFormat::Pretty);
        assert_eq!(config.drain_timeout, Duration::from_secs(5));
        assert_eq!(config.task_concurrency, 8);
        assert_eq!(config.task_lease_ttl, Duration::from_secs(90));
        assert_eq!(config.domain_timeouts.buyer, Duration::from_secs(3));
        assert_eq!(config.domain_timeouts.supplier, Duration::from_secs(4));
        assert_eq!(config.domain_timeouts.admin, Duration::from_secs(5));
    }
}
