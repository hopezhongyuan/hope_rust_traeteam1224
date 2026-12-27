//! `mall migrate`：一次性运维命令（冻结决议 D-03；I0-冻结包 B.1–B.6）。
//!
//! 行为：按编号顺序执行 `db/migrations/NNNN_<slug>.sql`；每个版本在**同一个事务**内
//! “执行脚本 + 写 `mall_meta.schema_migrations` 版本行”；已应用且校验和一致则跳过；
//! 校验和不一致、编号跳号、迁移文件自带事务语句一律立即失败；执行失败即停并回滚该版本，
//! 不做自动回滚；并发执行用会话级 advisory lock 串行化，取不到锁立即非零退出。
//! `mall serve` 不调用本模块。

use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use crate::pg::{Connection, ConnectionConfig, PgError, QueryResult};
use crate::sha256;

/// 会话级 advisory lock 固定 key（bigint）。
pub const ADVISORY_LOCK_KEY: i64 = 0x4D41_4C4C_5F4D_4947;

/// 冻结的 PostgreSQL 主版本（D-06）。
const REQUIRED_SERVER_MAJOR: i64 = 17;

const DEFAULT_MIGRATIONS_DIR: &str = "db/migrations";
const DEFAULT_TIMEOUT_SECS: u64 = 300;

/// 版本表放在 `mall` 之外，保住 70 表 / 571 字段口径（I0-冻结包 B.2）。
const VERSION_TABLE_SQL: &str = "CREATE SCHEMA mall_meta;
CREATE TABLE mall_meta.schema_migrations (
  version      text        PRIMARY KEY,
  checksum     text        NOT NULL,
  applied_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
  applied_by   text        NOT NULL,
  duration_ms  bigint      NOT NULL CHECK (duration_ms >= 0)
);
REVOKE ALL ON SCHEMA mall_meta FROM PUBLIC;";

const INSERT_VERSION_SQL: &str = "INSERT INTO mall_meta.schema_migrations (version, checksum, applied_at, applied_by, duration_ms) VALUES ($1, $2, clock_timestamp(), current_user, $3::bigint)";
const SELECT_APPLIED_SQL: &str = "SELECT version, checksum, applied_at::text, applied_by, duration_ms::text FROM mall_meta.schema_migrations";
const VERSION_TABLE_EXISTS_SQL: &str =
    "SELECT to_regclass('mall_meta.schema_migrations') IS NOT NULL";
const MALL_SCHEMA_EXISTS_SQL: &str =
    "SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'mall')";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MigrateMode {
    Apply,
    Status,
    DryRun,
}

#[derive(Debug)]
pub enum MigrateError {
    Config(String),
    Io {
        path: PathBuf,
        source: io::Error,
    },
    NotUtf8 {
        path: PathBuf,
    },
    InvalidFileName {
        name: String,
    },
    NoMigrations {
        dir: PathBuf,
    },
    DuplicateNumber {
        number: u32,
        first: String,
        second: String,
    },
    Gap {
        expected: u32,
        found: u32,
    },
    TransactionStatement {
        version: String,
        keyword: String,
        offset: usize,
    },
    UnknownApplied {
        version: String,
    },
    Reordered {
        version: String,
        expected: String,
    },
    ChecksumMismatch {
        version: String,
        recorded: String,
        on_disk: String,
    },
    UnregisteredSchema,
    ServerVersion {
        found: String,
        expected: i64,
    },
    LockUnavailable {
        key: i64,
    },
    Database {
        context: String,
        source: PgError,
    },
}

impl MigrateError {
    /// 配置类错误退出码 2（与 `mall serve` 一致），其余运行期失败退出码 1。
    pub fn exit_code(&self) -> i32 {
        match self {
            Self::Config(_) => 2,
            _ => 1,
        }
    }
}

impl fmt::Display for MigrateError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Config(message) => write!(formatter, "configuration error: {message}"),
            Self::Io { path, source } => write!(formatter, "cannot read {}: {source}", path.display()),
            Self::NotUtf8 { path } => {
                write!(formatter, "migration file {} is not valid UTF-8", path.display())
            }
            Self::InvalidFileName { name } => write!(
                formatter,
                "invalid migration file name {name}: expected NNNN_<slug>.sql with a 4-digit number and a lowercase slug"
            ),
            Self::NoMigrations { dir } => {
                write!(formatter, "no migration files found in {}", dir.display())
            }
            Self::DuplicateNumber {
                number,
                first,
                second,
            } => write!(
                formatter,
                "duplicate migration number {number:04}: {first} and {second}"
            ),
            Self::Gap { expected, found } => write!(
                formatter,
                "gap in migration numbering: expected {expected:04}, found {found:04}"
            ),
            Self::TransactionStatement {
                version,
                keyword,
                offset,
            } => write!(
                formatter,
                "migration {version} must not contain transaction statements (found {keyword} at byte {offset})"
            ),
            Self::UnknownApplied { version } => write!(
                formatter,
                "applied migration {version} is missing on disk; migration history is append-only"
            ),
            Self::Reordered { version, expected } => write!(
                formatter,
                "applied migration {version} is not at its prefix position (expected {expected}); migration history was reordered"
            ),
            Self::ChecksumMismatch {
                version,
                recorded,
                on_disk,
            } => write!(
                formatter,
                "checksum mismatch for {version}: recorded {recorded}, on disk {on_disk}"
            ),
            Self::UnregisteredSchema => write!(
                formatter,
                "schema mall exists but no migration is registered in mall_meta.schema_migrations; refusing to migrate a non-empty database"
            ),
            Self::ServerVersion { found, expected } => write!(
                formatter,
                "unsupported server version {found}: PostgreSQL major {expected} is frozen"
            ),
            Self::LockUnavailable { key } => write!(
                formatter,
                "could not acquire the session advisory lock {key}; another migration is running"
            ),
            Self::Database { context, source } => write!(formatter, "{context}: {source}"),
        }
    }
}

impl std::error::Error for MigrateError {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MigrationFile {
    pub number: u32,
    pub version: String,
    pub path: PathBuf,
    pub sql: String,
    pub checksum: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppliedVersion {
    pub version: String,
    pub checksum: String,
    pub applied_at: String,
    pub applied_by: String,
    pub duration_ms: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TransactionStatement {
    pub keyword: String,
    pub offset: usize,
}

struct Settings {
    config: ConnectionConfig,
    migrations_dir: PathBuf,
}

pub fn run(mode: MigrateMode) -> Result<(), MigrateError> {
    let settings = settings_from_env()?;
    let disk = load_migrations(&settings.migrations_dir)?;

    let mut connection =
        Connection::connect(&settings.config).map_err(|source| database("connect", source))?;
    let (server_number, server_name) = server_version(&mut connection)?;
    let major = server_number / 10_000;
    if major != REQUIRED_SERVER_MAJOR {
        return Err(MigrateError::ServerVersion {
            found: server_name,
            expected: REQUIRED_SERVER_MAJOR,
        });
    }

    println!(
        "mall migrate: target host={} port={} database={} user={} server={} advisory_lock_key={ADVISORY_LOCK_KEY}",
        settings.config.host,
        settings.config.port,
        settings.config.database,
        settings.config.user,
        server_name
    );

    let outcome = match mode {
        MigrateMode::Apply => apply(&mut connection, &disk),
        MigrateMode::Status | MigrateMode::DryRun => report(&mut connection, &disk, mode),
    };
    let _ = connection.terminate();
    outcome
}

fn settings_from_env() -> Result<Settings, MigrateError> {
    let lookup = |key: &str| {
        std::env::var(key)
            .ok()
            .filter(|value| !value.trim().is_empty())
    };
    let host = required(&lookup, "PGHOST")?;
    let database = required(&lookup, "PGDATABASE")?;
    let user = required(&lookup, "PGUSER")?;

    let port = match lookup("PGPORT") {
        Some(raw) => raw.parse::<u16>().map_err(|_| {
            MigrateError::Config("invalid key PGPORT: must be a port number".to_owned())
        })?,
        None => 5432,
    };
    let timeout = match lookup("MALL_MIGRATE_TIMEOUT_SECS") {
        Some(raw) => raw
            .parse::<u64>()
            .ok()
            .filter(|secs| *secs >= 1)
            .map(Duration::from_secs)
            .ok_or_else(|| {
                MigrateError::Config(
                    "invalid key MALL_MIGRATE_TIMEOUT_SECS: must be a positive integer".to_owned(),
                )
            })?,
        None => Duration::from_secs(DEFAULT_TIMEOUT_SECS),
    };
    let migrations_dir = lookup("MALL_MIGRATIONS_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(DEFAULT_MIGRATIONS_DIR));

    Ok(Settings {
        config: ConnectionConfig {
            host,
            port,
            user,
            database,
            password: lookup("PGPASSWORD"),
            timeout,
        },
        migrations_dir,
    })
}

fn required<F>(lookup: &F, key: &str) -> Result<String, MigrateError>
where
    F: Fn(&str) -> Option<String>,
{
    lookup(key).ok_or_else(|| MigrateError::Config(format!("missing required key {key}")))
}

fn database(context: &str, source: PgError) -> MigrateError {
    MigrateError::Database {
        context: context.to_owned(),
        source,
    }
}

fn server_version(connection: &mut Connection) -> Result<(i64, String), MigrateError> {
    let result = connection
        .simple_query(
            "SELECT current_setting('server_version_num')::bigint, current_setting('server_version')",
        )
        .map_err(|source| database("read server version", source))?;
    let row = result.rows.first().ok_or_else(|| {
        database(
            "read server version",
            PgError::Protocol("no rows".to_owned()),
        )
    })?;
    let number = row
        .first()
        .and_then(|value| value.as_deref())
        .and_then(|value| value.parse::<i64>().ok())
        .ok_or_else(|| {
            database(
                "read server version",
                PgError::Protocol("unparsable server_version_num".to_owned()),
            )
        })?;
    let name = row.get(1).cloned().flatten().unwrap_or_default();
    Ok((number, name))
}

fn apply(connection: &mut Connection, disk: &[MigrationFile]) -> Result<(), MigrateError> {
    if !try_lock(connection)? {
        return Err(MigrateError::LockUnavailable {
            key: ADVISORY_LOCK_KEY,
        });
    }
    let outcome = apply_locked(connection, disk);
    let _ = unlock(connection);
    outcome
}

fn apply_locked(connection: &mut Connection, disk: &[MigrationFile]) -> Result<(), MigrateError> {
    ensure_version_table(connection)?;
    let applied = read_applied(connection)?;
    check_schema_state(connection, applied.len())?;
    let pending = plan(disk, &applied)?;

    if pending.is_empty() {
        let current = applied
            .last()
            .map(|row| row.version.as_str())
            .unwrap_or("none");
        println!("mall migrate: up to date at {current}");
        return Ok(());
    }

    for migration in &pending {
        apply_one(connection, migration)?;
    }
    println!("mall migrate: applied {} migration(s)", pending.len());
    Ok(())
}

fn apply_one(connection: &mut Connection, migration: &MigrationFile) -> Result<(), MigrateError> {
    let context = format!("migration {}", migration.version);
    let started = Instant::now();
    exec(connection, "BEGIN", &context)?;

    let script = exec(connection, &migration.sql, &context);
    let duration_ms = i64::try_from(started.elapsed().as_millis()).unwrap_or(i64::MAX);
    let outcome = script
        .and_then(|_| insert_version(connection, migration, duration_ms))
        .and_then(|_| exec(connection, "COMMIT", &context))
        .map(|_| ());

    match outcome {
        Ok(()) => {
            println!(
                "mall migrate: applied {} (checksum {}, {} ms)",
                migration.version, migration.checksum, duration_ms
            );
            Ok(())
        }
        Err(error) => {
            let _ = connection.simple_query("ROLLBACK");
            Err(error)
        }
    }
}

fn insert_version(
    connection: &mut Connection,
    migration: &MigrationFile,
    duration_ms: i64,
) -> Result<(), MigrateError> {
    let duration = duration_ms.to_string();
    let params = [
        migration.version.as_str(),
        migration.checksum.as_str(),
        duration.as_str(),
    ];
    connection
        .query_params(INSERT_VERSION_SQL, &params)
        .map(|_| ())
        .map_err(|source| database(&format!("record {}", migration.version), source))
}

fn ensure_version_table(connection: &mut Connection) -> Result<(), MigrateError> {
    if scalar(connection, VERSION_TABLE_EXISTS_SQL, "detect version table")? == "t" {
        return Ok(());
    }
    exec(connection, "BEGIN", "version table")?;
    match exec(connection, VERSION_TABLE_SQL, "version table") {
        Ok(_) => exec(connection, "COMMIT", "version table").map(|_| ()),
        Err(error) => {
            let _ = connection.simple_query("ROLLBACK");
            Err(error)
        }
    }
}

fn read_applied(connection: &mut Connection) -> Result<Vec<AppliedVersion>, MigrateError> {
    if scalar(connection, VERSION_TABLE_EXISTS_SQL, "detect version table")? != "t" {
        return Ok(Vec::new());
    }
    let result = connection
        .simple_query(SELECT_APPLIED_SQL)
        .map_err(|source| database("read applied migrations", source))?;
    let mut applied = Vec::with_capacity(result.rows.len());
    for row in result.rows {
        let column = |index: usize, name: &str| {
            row.get(index).cloned().flatten().ok_or_else(|| {
                database(
                    "read applied migrations",
                    PgError::Protocol(format!("missing column {name}")),
                )
            })
        };
        applied.push(AppliedVersion {
            version: column(0, "version")?,
            checksum: column(1, "checksum")?,
            applied_at: column(2, "applied_at")?,
            applied_by: column(3, "applied_by")?,
            duration_ms: column(4, "duration_ms")?,
        });
    }
    Ok(applied)
}

fn check_schema_state(connection: &mut Connection, applied: usize) -> Result<(), MigrateError> {
    let mall_exists = scalar(connection, MALL_SCHEMA_EXISTS_SQL, "detect mall schema")? == "t";
    if mall_exists && applied == 0 {
        return Err(MigrateError::UnregisteredSchema);
    }
    Ok(())
}

fn try_lock(connection: &mut Connection) -> Result<bool, MigrateError> {
    let value = scalar(
        connection,
        &format!("SELECT pg_try_advisory_lock({ADVISORY_LOCK_KEY})"),
        "acquire advisory lock",
    )?;
    Ok(value == "t")
}

fn unlock(connection: &mut Connection) -> Result<(), MigrateError> {
    scalar(
        connection,
        &format!("SELECT pg_advisory_unlock({ADVISORY_LOCK_KEY})"),
        "release advisory lock",
    )
    .map(|_| ())
}

fn report(
    connection: &mut Connection,
    disk: &[MigrationFile],
    mode: MigrateMode,
) -> Result<(), MigrateError> {
    let applied = read_applied(connection)?;
    let pending = plan(disk, &applied)?;
    for file in disk {
        match applied.iter().find(|row| row.version == file.version) {
            Some(row) => println!(
                "applied {} checksum={} applied_at={} applied_by={} duration_ms={}",
                file.version, row.checksum, row.applied_at, row.applied_by, row.duration_ms
            ),
            None => println!("pending {} checksum={}", file.version, file.checksum),
        }
    }
    if mode == MigrateMode::DryRun {
        println!("mall migrate: would apply {} migration(s)", pending.len());
    }
    Ok(())
}

fn exec(
    connection: &mut Connection,
    sql: &str,
    context: &str,
) -> Result<QueryResult, MigrateError> {
    connection
        .simple_query(sql)
        .map_err(|source| database(context, source))
}

fn scalar(connection: &mut Connection, sql: &str, context: &str) -> Result<String, MigrateError> {
    let result = exec(connection, sql, context)?;
    result.first_value().map(str::to_owned).ok_or_else(|| {
        database(
            context,
            PgError::Protocol("query returned no value".to_owned()),
        )
    })
}

/// 读取迁移目录并校验：文件名、编号从 0001 起连续、文件为 UTF-8、不得自带事务语句。
pub fn load_migrations(dir: &Path) -> Result<Vec<MigrationFile>, MigrateError> {
    let entries = fs::read_dir(dir).map_err(|source| MigrateError::Io {
        path: dir.to_path_buf(),
        source,
    })?;

    let mut files = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|source| MigrateError::Io {
            path: dir.to_path_buf(),
            source,
        })?;
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("sql") {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        let stem = name.strip_suffix(".sql").unwrap_or(name.as_str());
        let (number, version) = parse_version(stem)
            .ok_or_else(|| MigrateError::InvalidFileName { name: name.clone() })?;

        let bytes = fs::read(&path).map_err(|source| MigrateError::Io {
            path: path.clone(),
            source,
        })?;
        let checksum = sha256::hex_digest(&bytes);
        let sql =
            String::from_utf8(bytes).map_err(|_| MigrateError::NotUtf8 { path: path.clone() })?;

        if let Some(statement) = find_transaction_statements(&sql).into_iter().next() {
            return Err(MigrateError::TransactionStatement {
                version,
                keyword: statement.keyword,
                offset: statement.offset,
            });
        }

        files.push(MigrationFile {
            number,
            version,
            path,
            sql,
            checksum,
        });
    }

    files.sort_by_key(|file| file.number);
    let Some(first) = files.first() else {
        return Err(MigrateError::NoMigrations {
            dir: dir.to_path_buf(),
        });
    };
    if first.number != 1 {
        return Err(MigrateError::Gap {
            expected: 1,
            found: first.number,
        });
    }
    for pair in files.windows(2) {
        let previous = &pair[0];
        let current = &pair[1];
        if current.number == previous.number {
            return Err(MigrateError::DuplicateNumber {
                number: current.number,
                first: previous.version.clone(),
                second: current.version.clone(),
            });
        }
        if current.number != previous.number + 1 {
            return Err(MigrateError::Gap {
                expected: previous.number + 1,
                found: current.number,
            });
        }
    }

    Ok(files)
}

/// `NNNN_<slug>`：4 位十进制编号 + 全小写下划线 slug。
pub fn parse_version(stem: &str) -> Option<(u32, String)> {
    let (number, slug) = stem.split_once('_')?;
    if number.len() != 4 || !number.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    if slug.is_empty()
        || !slug
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_')
    {
        return None;
    }
    Some((number.parse().ok()?, stem.to_owned()))
}

/// 计算待应用序列：已应用版本必须是磁盘序列的前缀且校验和一致，否则立即失败。
pub fn plan(
    disk: &[MigrationFile],
    applied: &[AppliedVersion],
) -> Result<Vec<MigrationFile>, MigrateError> {
    let mut ordered: Vec<&AppliedVersion> = applied.iter().collect();
    ordered.sort_by_key(|row| version_number(&row.version));

    if ordered.len() > disk.len() {
        return Err(MigrateError::UnknownApplied {
            version: ordered[disk.len()].version.clone(),
        });
    }

    for (index, row) in ordered.iter().enumerate() {
        let file = &disk[index];
        if file.version != row.version {
            return Err(
                if disk
                    .iter()
                    .any(|candidate| candidate.version == row.version)
                {
                    MigrateError::Reordered {
                        version: row.version.clone(),
                        expected: file.version.clone(),
                    }
                } else {
                    MigrateError::UnknownApplied {
                        version: row.version.clone(),
                    }
                },
            );
        }
        if file.checksum != row.checksum {
            return Err(MigrateError::ChecksumMismatch {
                version: row.version.clone(),
                recorded: row.checksum.clone(),
                on_disk: file.checksum.clone(),
            });
        }
    }

    Ok(disk[ordered.len()..].to_vec())
}

fn version_number(version: &str) -> u32 {
    version
        .split_once('_')
        .and_then(|(number, _)| number.parse().ok())
        .unwrap_or(u32::MAX)
}

/// 扫描 SQL 文本，返回**顶层**事务控制语句（迁移文件禁止自带 BEGIN/COMMIT）。
///
/// 扫描时跳过行注释、块注释（可嵌套）、单引号字符串（含 `E'...'` 反斜杠转义）、
/// 双引号标识符与 `$$`/`$tag$` 引用体，因此 PL/pgSQL 与 DO 块内的 `BEGIN`/`END` 不误报。
pub fn find_transaction_statements(sql: &str) -> Vec<TransactionStatement> {
    let bytes = sql.as_bytes();
    let mut found = Vec::new();
    let mut pos = 0usize;
    let mut statement_start = true;

    while pos < bytes.len() {
        let byte = bytes[pos];

        if byte.is_ascii_whitespace() {
            pos += 1;
            continue;
        }
        if byte == b'-' && bytes.get(pos + 1) == Some(&b'-') {
            while pos < bytes.len() && bytes[pos] != b'\n' {
                pos += 1;
            }
            continue;
        }
        if byte == b'/' && bytes.get(pos + 1) == Some(&b'*') {
            pos = skip_block_comment(bytes, pos);
            continue;
        }
        if byte == b'\'' || byte == b'"' {
            pos = skip_quoted(bytes, pos, byte, false);
            statement_start = false;
            continue;
        }
        if byte == b'$' {
            match dollar_tag_end(bytes, pos) {
                Some(tag_end) => {
                    let tag = &bytes[pos..tag_end];
                    pos = tag_end;
                    while pos < bytes.len() {
                        if bytes[pos] == b'$' && bytes[pos..].starts_with(tag) {
                            pos += tag.len();
                            break;
                        }
                        pos += 1;
                    }
                    statement_start = false;
                    continue;
                }
                None => {
                    pos += 1;
                    statement_start = false;
                    continue;
                }
            }
        }
        if byte.is_ascii_alphabetic() || byte == b'_' {
            let start = pos;
            while pos < bytes.len() && (bytes[pos].is_ascii_alphanumeric() || bytes[pos] == b'_') {
                pos += 1;
            }
            let word = &sql[start..pos];
            if (word == "E" || word == "e") && bytes.get(pos) == Some(&b'\'') {
                pos = skip_quoted(bytes, pos, b'\'', true);
                statement_start = false;
                continue;
            }
            if statement_start {
                let upper = word.to_ascii_uppercase();
                match upper.as_str() {
                    "BEGIN" | "COMMIT" | "ROLLBACK" | "END" => {
                        found.push(TransactionStatement {
                            keyword: upper,
                            offset: start,
                        });
                    }
                    "START" => {
                        if next_word(bytes, pos).eq_ignore_ascii_case("transaction") {
                            found.push(TransactionStatement {
                                keyword: "START TRANSACTION".to_owned(),
                                offset: start,
                            });
                        }
                    }
                    _ => {}
                }
            }
            statement_start = false;
            continue;
        }
        if byte == b';' {
            statement_start = true;
            pos += 1;
            continue;
        }
        pos += 1;
        statement_start = false;
    }

    found
}

fn skip_block_comment(bytes: &[u8], pos: usize) -> usize {
    let mut depth = 1usize;
    let mut index = pos + 2;
    while index < bytes.len() && depth > 0 {
        if bytes[index] == b'/' && bytes.get(index + 1) == Some(&b'*') {
            depth += 1;
            index += 2;
        } else if bytes[index] == b'*' && bytes.get(index + 1) == Some(&b'/') {
            depth -= 1;
            index += 2;
        } else {
            index += 1;
        }
    }
    index.min(bytes.len())
}

fn skip_quoted(bytes: &[u8], pos: usize, quote: u8, escape: bool) -> usize {
    let mut index = pos + 1;
    while index < bytes.len() {
        if escape && bytes[index] == b'\\' {
            index += 2;
            continue;
        }
        if bytes[index] == quote {
            if bytes.get(index + 1) == Some(&quote) {
                index += 2;
                continue;
            }
            return (index + 1).min(bytes.len());
        }
        index += 1;
    }
    bytes.len()
}

fn dollar_tag_end(bytes: &[u8], pos: usize) -> Option<usize> {
    let mut index = pos + 1;
    if index < bytes.len() && (bytes[index].is_ascii_alphabetic() || bytes[index] == b'_') {
        while index < bytes.len() && (bytes[index].is_ascii_alphanumeric() || bytes[index] == b'_')
        {
            index += 1;
        }
    }
    if index < bytes.len() && bytes[index] == b'$' {
        Some(index + 1)
    } else {
        None
    }
}

fn next_word(bytes: &[u8], pos: usize) -> String {
    let mut index = pos;
    while index < bytes.len() && bytes[index].is_ascii_whitespace() {
        index += 1;
    }
    let start = index;
    while index < bytes.len() && (bytes[index].is_ascii_alphanumeric() || bytes[index] == b'_') {
        index += 1;
    }
    String::from_utf8_lossy(&bytes[start..index]).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(number: u32, version: &str, checksum: &str) -> MigrationFile {
        MigrationFile {
            number,
            version: version.to_owned(),
            path: PathBuf::from(format!("db/migrations/{version}.sql")),
            sql: String::new(),
            checksum: checksum.to_owned(),
        }
    }

    fn applied(version: &str, checksum: &str) -> AppliedVersion {
        AppliedVersion {
            version: version.to_owned(),
            checksum: checksum.to_owned(),
            applied_at: "2026-12-27 00:00:00+00".to_owned(),
            applied_by: "mall_migrator".to_owned(),
            duration_ms: "12".to_owned(),
        }
    }

    fn temp_dir(label: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("mall-migrate-unit-{label}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn parses_only_well_formed_versions() {
        assert_eq!(
            parse_version("0001_baseline_v1_3"),
            Some((1, "0001_baseline_v1_3".to_owned()))
        );
        assert_eq!(
            parse_version("0012_add_index"),
            Some((12, "0012_add_index".to_owned()))
        );
        assert_eq!(parse_version("0001"), None);
        assert_eq!(parse_version("001_x"), None);
        assert_eq!(parse_version("00001_x"), None);
        assert_eq!(parse_version("0001_Bad-Slug"), None);
        assert_eq!(parse_version("0001_"), None);
        assert_eq!(parse_version("abcd_slug"), None);
    }

    #[test]
    fn loads_files_in_number_order_and_ignores_non_sql() {
        let dir = temp_dir("load");
        fs::write(dir.join("README.md"), "not a migration\n").expect("write readme");
        fs::write(dir.join("0002_second.sql"), "CREATE TABLE b(id int);\n").expect("write 0002");
        fs::write(dir.join("0001_first.sql"), "CREATE TABLE a(id int);\n").expect("write 0001");

        let files = load_migrations(&dir).expect("load migrations");
        let versions: Vec<&str> = files.iter().map(|f| f.version.as_str()).collect();
        assert_eq!(versions, vec!["0001_first", "0002_second"]);
        assert_eq!(files[0].number, 1);
        assert_eq!(
            files[0].checksum,
            sha256::hex_digest(b"CREATE TABLE a(id int);\n")
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn load_rejects_gaps_duplicates_and_empty_directories() {
        let gap_dir = temp_dir("gap");
        fs::write(gap_dir.join("0001_a.sql"), "SELECT 1;\n").expect("write");
        fs::write(gap_dir.join("0003_c.sql"), "SELECT 1;\n").expect("write");
        match load_migrations(&gap_dir) {
            Err(MigrateError::Gap { expected, found }) => {
                assert_eq!((expected, found), (2, 3));
            }
            other => panic!("expected gap error, got {other:?}"),
        }

        let duplicate_dir = temp_dir("duplicate");
        fs::write(duplicate_dir.join("0001_a.sql"), "SELECT 1;\n").expect("write");
        fs::write(duplicate_dir.join("0001_b.sql"), "SELECT 1;\n").expect("write");
        assert!(matches!(
            load_migrations(&duplicate_dir),
            Err(MigrateError::DuplicateNumber { number: 1, .. })
        ));

        let empty_dir = temp_dir("empty");
        assert!(matches!(
            load_migrations(&empty_dir),
            Err(MigrateError::NoMigrations { .. })
        ));

        let bad_name_dir = temp_dir("bad-name");
        fs::write(bad_name_dir.join("1_bad.sql"), "SELECT 1;\n").expect("write");
        assert!(matches!(
            load_migrations(&bad_name_dir),
            Err(MigrateError::InvalidFileName { .. })
        ));

        for dir in [gap_dir, duplicate_dir, empty_dir, bad_name_dir] {
            let _ = fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn load_rejects_files_with_transaction_statements() {
        let dir = temp_dir("wrapper");
        fs::write(
            dir.join("0001_wrapped.sql"),
            "BEGIN;\nCREATE TABLE a(id int);\nCOMMIT;\n",
        )
        .expect("write");
        match load_migrations(&dir) {
            Err(MigrateError::TransactionStatement {
                version, keyword, ..
            }) => {
                assert_eq!(version, "0001_wrapped");
                assert_eq!(keyword, "BEGIN");
            }
            other => panic!("expected transaction statement error, got {other:?}"),
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn plan_returns_pending_versions_for_a_clean_prefix() {
        let disk = vec![
            file(1, "0001_a", "aa"),
            file(2, "0002_b", "bb"),
            file(3, "0003_c", "cc"),
        ];
        let pending = plan(&disk, &[applied("0001_a", "aa")]).expect("plan");
        let versions: Vec<&str> = pending.iter().map(|f| f.version.as_str()).collect();
        assert_eq!(versions, vec!["0002_b", "0003_c"]);

        let none = plan(
            &disk,
            &[
                applied("0001_a", "aa"),
                applied("0002_b", "bb"),
                applied("0003_c", "cc"),
            ],
        )
        .expect("plan");
        assert!(none.is_empty());
    }

    #[test]
    fn plan_rejects_checksum_mismatch_unknown_and_reordered_versions() {
        let disk = vec![file(1, "0001_a", "aa"), file(2, "0002_b", "bb")];

        assert!(matches!(
            plan(&disk, &[applied("0001_a", "changed")]),
            Err(MigrateError::ChecksumMismatch { .. })
        ));
        assert!(matches!(
            plan(&disk, &[applied("0009_missing", "zz")]),
            Err(MigrateError::UnknownApplied { .. })
        ));
        assert!(matches!(
            plan(&disk, &[applied("0002_b", "bb")]),
            Err(MigrateError::Reordered { .. })
        ));
        assert!(matches!(
            plan(
                &disk,
                &[
                    applied("0001_a", "aa"),
                    applied("0002_b", "bb"),
                    applied("0003_c", "cc")
                ]
            ),
            Err(MigrateError::UnknownApplied { .. })
        ));
    }

    #[test]
    fn transaction_scanner_ignores_comments_strings_and_dollar_bodies() {
        let sql = "-- BEGIN; in a line comment\n\
                   /* COMMIT; in a block comment /* nested BEGIN; */ */\n\
                   CREATE TABLE t(id int DEFAULT 1, note text DEFAULT 'BEGIN; COMMIT;');\n\
                   CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql AS $$\n\
                   BEGIN\n\
                   RAISE EXCEPTION 'x';\n\
                   END $$;\n\
                   DO $roles$ BEGIN PERFORM 1; END $roles$;\n\
                   SELECT E'BEGIN;\\'COMMIT;';\n";
        assert!(
            find_transaction_statements(sql).is_empty(),
            "found: {:?}",
            find_transaction_statements(sql)
        );
    }

    #[test]
    fn transaction_scanner_reports_top_level_statements_with_offsets() {
        let sql = "CREATE TABLE a(id int);\nBEGIN;\nCREATE TABLE b(id int);\nCOMMIT;\n";
        let found = find_transaction_statements(sql);
        let keywords: Vec<&str> = found.iter().map(|s| s.keyword.as_str()).collect();
        assert_eq!(keywords, vec!["BEGIN", "COMMIT"]);
        assert_eq!(found[0].offset, sql.find("BEGIN;").expect("offset"));
        assert_eq!(found[1].offset, sql.find("COMMIT;").expect("offset"));

        assert_eq!(
            find_transaction_statements("START TRANSACTION; SELECT 1;")[0].keyword,
            "START TRANSACTION"
        );
        assert!(find_transaction_statements("SELECT 1; ROLLBACK;").len() == 1);
    }

    #[test]
    fn baseline_migration_file_has_no_transaction_statements() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(Path::parent)
            .expect("workspace root")
            .join("db/migrations/0001_baseline_v1_3.sql");
        let sql = fs::read_to_string(&path).expect("read baseline migration");
        assert!(
            find_transaction_statements(&sql).is_empty(),
            "found: {:?}",
            find_transaction_statements(&sql)
        );
        assert!(sql.contains("CREATE SCHEMA mall;"));
        assert!(sql.contains("CREATE ROLE mall_command NOLOGIN;"));
    }

    #[test]
    fn config_errors_exit_with_code_two() {
        assert_eq!(MigrateError::Config("x".to_owned()).exit_code(), 2);
        assert_eq!(MigrateError::UnregisteredSchema.exit_code(), 1);
        assert_eq!(
            MigrateError::LockUnavailable {
                key: ADVISORY_LOCK_KEY
            }
            .exit_code(),
            1
        );
    }
}
