//! `mall migrate`：一次性运维命令（冻结决议 D-03；I0-冻结包 B.1–B.6）。
//!
//! 行为：按编号顺序执行 `db/migrations/NNNN_<slug>.sql`；每个版本在**同一个事务**内
//! “执行脚本 + 写 `mall_meta.schema_migrations` 版本行”；已应用且校验和一致则跳过；
//! 校验和不一致、编号跳号、迁移文件自带事务语句一律立即失败；执行失败即停并回滚该版本，
//! 不做自动回滚；并发执行用会话级 advisory lock 串行化，取不到锁立即非零退出。
//! `mall serve` 不调用本模块。
//!
//! 数据库访问全部走 SQLx（架构基线）：运行时 `query`/`query_scalar`/`raw_sql`，
//! 不使用编译期查询宏，因此不需要数据库连接或 `.sqlx` 离线缓存。
//!
//! 安全约束（SEC01-I002-01..04）：
//! 1. 本构建为 `tls-none`，因此**只接受 Unix socket**：`PGHOST` 必须是绝对路径（socket 目录），
//!    任何主机名或 IP 在连接前即被拒绝，不存在 TCP 明文传输 SQL 或口令的可能。
//!    切换点：未来确需 TCP 时，先在 `Cargo.toml` 打开 `sqlx` 的 TLS feature（如 `tls-rustls-ring`），
//!    再放宽此处校验并补充 TLS 用例；在此之前硬拒绝是唯一安全选项。
//! 2. 迁移锁握在**专用连接**（`mall-migrate-lock`）上，这条连接只执行 advisory lock 语句，
//!    绝不执行迁移脚本；迁移脚本内出现任何 advisory lock 函数会被静态拒绝。
//! 3. 每个迁移版本使用**独立连接**，前一个脚本设置的会话 GUC（`TimeZone`、`DateStyle` 等）
//!    不会带到下一个版本。
//! 4. `.sql` 必须是迁移目录内的普通文件：符号链接（lstat 判定）与解析后越出目录的路径一律拒绝。

use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use sha2::{Digest, Sha256};
use sqlx::postgres::{PgConnectOptions, PgConnection};
use sqlx::{ConnectOptions, Connection, Row};

/// 会话级 advisory lock 固定 key（bigint）。
pub const ADVISORY_LOCK_KEY: i64 = 0x4D41_4C4C_5F4D_4947;

/// 冻结的 PostgreSQL 主版本（D-06）。
const REQUIRED_SERVER_MAJOR: i64 = 17;

const DEFAULT_MIGRATIONS_DIR: &str = "db/migrations";
const DEFAULT_CONNECT_TIMEOUT_SECS: u64 = 300;

/// 迁移锁专用连接的应用名：只执行 advisory lock 语句。
const LOCK_APP_NAME: &str = "mall-migrate-lock";
/// 版本表读写与迁移脚本连接的应用名。
const WORK_APP_NAME: &str = "mall-migrate";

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

const INSERT_VERSION_SQL: &str = "INSERT INTO mall_meta.schema_migrations (version, checksum, applied_at, applied_by, duration_ms) VALUES ($1, $2, clock_timestamp(), session_user, $3)";
const SELECT_APPLIED_SQL: &str = "SELECT version, checksum, applied_at::text, applied_by, duration_ms::text FROM mall_meta.schema_migrations";
const VERSION_TABLE_EXISTS_SQL: &str =
    "SELECT to_regclass('mall_meta.schema_migrations') IS NOT NULL";
const MALL_SCHEMA_EXISTS_SQL: &str =
    "SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'mall')";

const HEX: &[u8; 16] = b"0123456789abcdef";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MigrateMode {
    Apply,
    Status,
    DryRun,
}

#[derive(Debug)]
pub enum MigrateError {
    Config(String),
    NonSocketHost {
        host: String,
    },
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
    Symlink {
        name: String,
    },
    OutsideDirectory {
        name: String,
        resolved: PathBuf,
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
    AdvisoryLockReference {
        version: String,
        identifier: String,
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
    ConnectTimeout {
        secs: u64,
    },
    PgOptionsRejected,
    SessionIdentity {
        session_user: String,
        current_user: String,
        role: String,
        authenticated_user: Option<String>,
    },
    Database {
        context: String,
        source: sqlx::Error,
    },
}

impl MigrateError {
    /// 配置类错误退出码 2（与 `mall serve` 一致），其余运行期失败退出码 1。
    pub fn exit_code(&self) -> i32 {
        match self {
            Self::Config(_) | Self::NonSocketHost { .. } => 2,
            _ => 1,
        }
    }
}

impl fmt::Display for MigrateError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Config(message) => write!(formatter, "configuration error: {message}"),
            Self::NonSocketHost { host } => write!(
                formatter,
                "refusing to connect to {host:?}: this build has no TLS backend (sqlx tls-none), \
                 so only a Unix socket directory is accepted (PGHOST must be an absolute path); \
                 SQL and passwords must never travel in cleartext over TCP"
            ),
            Self::Io { path, source } => {
                write!(formatter, "cannot read {}: {source}", path.display())
            }
            Self::NotUtf8 { path } => write!(
                formatter,
                "migration file {} is not valid UTF-8",
                path.display()
            ),
            Self::InvalidFileName { name } => write!(
                formatter,
                "invalid migration file name {name}: expected NNNN_<slug>.sql with a 4-digit number and a lowercase slug"
            ),
            Self::Symlink { name } => write!(
                formatter,
                "migration entry {name} is a symbolic link; migrations must be regular files inside the migrations directory"
            ),
            Self::OutsideDirectory { name, resolved } => write!(
                formatter,
                "migration entry {name} resolves to {} outside the migrations directory",
                resolved.display()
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
            Self::AdvisoryLockReference {
                version,
                identifier,
                offset,
            } => write!(
                formatter,
                "migration {version} must not reference advisory lock functions (found {identifier} at byte {offset}); \
                 the migration lock is held on a dedicated connection"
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
            Self::ConnectTimeout { secs } => {
                write!(formatter, "connect timed out after {secs}s")
            }
            Self::PgOptionsRejected => write!(
                formatter,
                "refusing to run migrations: the process environment sets PGOPTIONS; migrations \
                 and verification do not accept PGOPTIONS (startup options such as -c role=… or \
                 -c statement_timeout=… would silently change the authenticated identity or session \
                 GUCs), so no connection is opened and nothing is changed; use the tool's own \
                 MALL_*_CONNECT_TIMEOUT_SECS (MALL_MIGRATE_CONNECT_TIMEOUT_SECS / \
                 MALL_VERIFY_CONNECT_TIMEOUT_SECS) for timeouts and similar parameters instead \
                 (迁移与校验不接受 PGOPTIONS，超时等参数请用工具自带的 MALL_*_CONNECT_TIMEOUT_SECS)"
            ),
            Self::SessionIdentity {
                session_user,
                current_user,
                role,
                authenticated_user,
            } => write!(
                formatter,
                "refusing to run migrations: session identity is not the authenticated role \
                 (session_user={session_user}, current_user={current_user}, role={role}, \
                 pg_stat_activity.usename={authenticated}); \
                 role switching via PGOPTIONS / SET ROLE / SET SESSION AUTHORIZATION is not allowed",
                authenticated = authenticated_user.as_deref().unwrap_or("NULL")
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

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AdvisoryLockReference {
    pub identifier: String,
    pub offset: usize,
}

struct Settings {
    socket_dir: String,
    port: u16,
    user: String,
    database: String,
    password: Option<String>,
    connect_timeout: Duration,
    migrations_dir: PathBuf,
}

pub async fn run(mode: MigrateMode) -> Result<(), MigrateError> {
    // 必须在读取任何配置、打开任何连接之前拒绝：PGOPTIONS 一旦存在，sqlx 会把它写进启动 options。
    reject_pgoptions()?;
    let settings = settings_from_env()?;
    let disk = load_migrations(&settings.migrations_dir)?;

    let (server_number, server_name) = {
        let mut probe = connect(&settings, WORK_APP_NAME).await?;
        let version = server_version(&mut probe).await;
        let _ = probe.close().await;
        version?
    };
    let major = server_number / 10_000;
    if major != REQUIRED_SERVER_MAJOR {
        return Err(MigrateError::ServerVersion {
            found: server_name,
            expected: REQUIRED_SERVER_MAJOR,
        });
    }

    println!(
        "mall migrate: target host={} port={} database={} user={} server={} advisory_lock_key={ADVISORY_LOCK_KEY}",
        settings.socket_dir, settings.port, settings.database, settings.user, server_name
    );

    match mode {
        MigrateMode::Apply => apply(&settings, &disk).await,
        MigrateMode::Status | MigrateMode::DryRun => report(&settings, &disk, mode).await,
    }
}

fn settings_from_env() -> Result<Settings, MigrateError> {
    let lookup = |key: &str| {
        std::env::var(key)
            .ok()
            .filter(|value| !value.trim().is_empty())
    };
    let socket_dir = required(&lookup, "PGHOST")?;
    // SEC01-I002-01：tls-none 构建只接受 Unix socket，连接前拒绝任何主机名/IP。
    if !socket_dir.starts_with('/') {
        return Err(MigrateError::NonSocketHost { host: socket_dir });
    }
    let database = required(&lookup, "PGDATABASE")?;
    let user = required(&lookup, "PGUSER")?;

    let port = match lookup("PGPORT") {
        Some(raw) => raw.parse::<u16>().map_err(|_| {
            MigrateError::Config("invalid key PGPORT: must be a port number".to_owned())
        })?,
        None => 5432,
    };
    let connect_timeout = match lookup("MALL_MIGRATE_CONNECT_TIMEOUT_SECS") {
        Some(raw) => raw
            .parse::<u64>()
            .ok()
            .filter(|secs| *secs >= 1)
            .map(Duration::from_secs)
            .ok_or_else(|| {
                MigrateError::Config(
                    "invalid key MALL_MIGRATE_CONNECT_TIMEOUT_SECS: must be a positive integer"
                        .to_owned(),
                )
            })?,
        None => Duration::from_secs(DEFAULT_CONNECT_TIMEOUT_SECS),
    };
    let migrations_dir = lookup("MALL_MIGRATIONS_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(DEFAULT_MIGRATIONS_DIR));

    Ok(Settings {
        socket_dir,
        port,
        user,
        database,
        password: lookup("PGPASSWORD"),
        connect_timeout,
        migrations_dir,
    })
}

fn required<F>(lookup: &F, key: &str) -> Result<String, MigrateError>
where
    F: Fn(&str) -> Option<String>,
{
    lookup(key).ok_or_else(|| MigrateError::Config(format!("missing required key {key}")))
}

fn database(context: &str, source: sqlx::Error) -> MigrateError {
    MigrateError::Database {
        context: context.to_owned(),
        source,
    }
}

/// 只经 Unix socket 建连（`socket_dir` 已在 `settings_from_env` 校验为绝对路径）。
async fn connect(
    settings: &Settings,
    application_name: &str,
) -> Result<PgConnection, MigrateError> {
    // 兜底复核：任何建连路径都必须先确认进程环境没有 PGOPTIONS（run() 已在最前面拒绝过一次）。
    reject_pgoptions()?;
    let mut options = PgConnectOptions::new()
        .username(&settings.user)
        .database(&settings.database)
        .port(settings.port)
        .socket(&settings.socket_dir)
        .application_name(application_name)
        // 语句文本不进日志，迁移器自身只打印版本、校验和与耗时。
        .disable_statement_logging();
    if let Some(password) = &settings.password {
        options = options.password(password);
    }

    let mut connection = match tokio::time::timeout(
        settings.connect_timeout,
        PgConnection::connect_with(&options),
    )
    .await
    {
        Ok(Ok(connection)) => connection,
        Ok(Err(source)) => return Err(database("connect", source)),
        Err(_) => {
            return Err(MigrateError::ConnectTimeout {
                secs: settings.connect_timeout.as_secs(),
            })
        }
    };
    ensure_session_identity(&mut connection).await?;
    Ok(connection)
}

/// 进程环境**存在** `PGOPTIONS`（空串也算存在）即拒绝，且在建立任何连接之前拒绝。
///
/// sqlx 0.8.6 的 `PgConnectOptions::new()` 会把 `PGOPTIONS` 原样写进启动 options，而 `.options()`
/// 只能追加、不能清空；`-c role=…` 会让会话身份偏离认证者（Security-01 实测）。这里不采用"删掉该环境
/// 变量后继续执行"的做法：`#[tokio::main]` 入口已拉起多线程运行时，多线程下改环境变量违反 std 契约
/// （2024 edition 已标 `unsafe`），且会静默吞掉操作者通过 `PGOPTIONS` 传入的合法参数。
fn reject_pgoptions() -> Result<(), MigrateError> {
    if std::env::var_os("PGOPTIONS").is_some() {
        return Err(MigrateError::PgOptionsRejected);
    }
    Ok(())
}

/// 会话身份判据（纯函数，便于单测）：必须 `current_user = session_user`、`role` 未切到其它角色
/// （`none` 或等于认证角色本身），且连接认证用户 `pg_stat_activity.usename` 等于 `session_user`。
/// `SET ROLE` / 启动参数 `-c role=…` 会让 `current_user` 偏离认证者；`SET SESSION AUTHORIZATION`
/// 会同时改写 `session_user` 与 `current_user`（三者一致），只有 `usename` 仍记录真实连接认证用户。
fn session_identity_ok(
    session_user: &str,
    current_user: &str,
    role: &str,
    authenticated_user: Option<&str>,
) -> bool {
    current_user == session_user
        && (role == "none" || role == session_user)
        && authenticated_user == Some(session_user)
}

const SESSION_IDENTITY_SQL: &str = "SELECT session_user::text, current_user::text, \
     pg_catalog.current_setting('role'), \
     (SELECT usename::text FROM pg_catalog.pg_stat_activity \
       WHERE pid = pg_catalog.pg_backend_pid())";

/// 建连后立即校验会话身份：必须 `current_user = session_user`、未通过 role 切换身份，且连接认证用户
/// 等于 `session_user`，否则 fail-closed（退出码 1；此时尚未产生任何变更）。
/// 非超级用户读取自己这一行 `pg_stat_activity` 不需要额外权限。
async fn ensure_session_identity(connection: &mut PgConnection) -> Result<(), MigrateError> {
    let row = sqlx::query(SESSION_IDENTITY_SQL)
        .fetch_one(&mut *connection)
        .await
        .map_err(|source| database("read session identity", source))?;
    let session_user = row
        .try_get::<String, _>(0)
        .map_err(|source| database("read session identity", source))?;
    let current_user = row
        .try_get::<String, _>(1)
        .map_err(|source| database("read session identity", source))?;
    let role = row
        .try_get::<String, _>(2)
        .map_err(|source| database("read session identity", source))?;
    let authenticated_user = row
        .try_get::<Option<String>, _>(3)
        .map_err(|source| database("read session identity", source))?;
    if !session_identity_ok(
        &session_user,
        &current_user,
        &role,
        authenticated_user.as_deref(),
    ) {
        return Err(MigrateError::SessionIdentity {
            session_user,
            current_user,
            role,
            authenticated_user,
        });
    }
    Ok(())
}

#[cfg(test)]
mod session_identity_tests {
    use super::session_identity_ok;

    #[test]
    fn accepts_authenticated_session() {
        assert!(session_identity_ok("trae", "trae", "none", Some("trae")));
        assert!(session_identity_ok("trae", "trae", "trae", Some("trae")));
        assert!(session_identity_ok(
            "lowpriv",
            "lowpriv",
            "none",
            Some("lowpriv")
        ));
    }

    #[test]
    fn rejects_role_switch() {
        assert!(!session_identity_ok(
            "trae",
            "lowpriv",
            "lowpriv",
            Some("trae")
        ));
        assert!(!session_identity_ok(
            "trae",
            "lowpriv",
            "none",
            Some("trae")
        ));
        assert!(!session_identity_ok(
            "lowpriv",
            "trae",
            "trae",
            Some("lowpriv")
        ));
        assert!(!session_identity_ok(
            "trae",
            "trae",
            "lowpriv",
            Some("trae")
        ));
    }

    #[test]
    fn rejects_session_authorization_switch() {
        // SET SESSION AUTHORIZATION 同时改写 session_user 与 current_user，三者一致；
        // 只有 pg_stat_activity.usename 仍记录真实连接认证用户。
        assert!(!session_identity_ok(
            "other_super",
            "other_super",
            "none",
            Some("trae")
        ));
        assert!(!session_identity_ok(
            "other_super",
            "other_super",
            "other_super",
            Some("trae")
        ));
        // 读不到自己这一行（NULL）同样 fail-closed。
        assert!(!session_identity_ok("trae", "trae", "none", None));
    }
}

async fn server_version(connection: &mut PgConnection) -> Result<(i64, String), MigrateError> {
    let row = sqlx::query(
        "SELECT current_setting('server_version_num')::bigint, current_setting('server_version')",
    )
    .fetch_one(&mut *connection)
    .await
    .map_err(|source| database("read server version", source))?;
    let number = row
        .try_get::<i64, _>(0)
        .map_err(|source| database("read server version", source))?;
    let name = row
        .try_get::<String, _>(1)
        .map_err(|source| database("read server version", source))?;
    Ok((number, name))
}

async fn apply(settings: &Settings, disk: &[MigrationFile]) -> Result<(), MigrateError> {
    // SEC01-I002-02：锁握在专用连接上，这条连接只跑 advisory lock 语句。
    let mut lock_connection = connect(settings, LOCK_APP_NAME).await?;
    if !try_lock(&mut lock_connection).await? {
        let _ = lock_connection.close().await;
        return Err(MigrateError::LockUnavailable {
            key: ADVISORY_LOCK_KEY,
        });
    }
    let outcome = apply_locked(settings, disk).await;
    let _ = unlock(&mut lock_connection).await;
    let _ = lock_connection.close().await;
    outcome
}

async fn apply_locked(settings: &Settings, disk: &[MigrationFile]) -> Result<(), MigrateError> {
    let applied = {
        let mut meta = connect(settings, WORK_APP_NAME).await?;
        let result = async {
            ensure_version_table(&mut meta).await?;
            let applied = read_applied(&mut meta).await?;
            check_schema_state(&mut meta, applied.len()).await?;
            Ok::<Vec<AppliedVersion>, MigrateError>(applied)
        }
        .await;
        let _ = meta.close().await;
        result?
    };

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
        apply_one(settings, migration).await?;
    }
    println!("mall migrate: applied {} migration(s)", pending.len());
    Ok(())
}

async fn apply_one(settings: &Settings, migration: &MigrationFile) -> Result<(), MigrateError> {
    // SEC01-I002-03：每个版本独立连接，前一个脚本的会话 GUC 不会泄漏到下一个版本。
    let mut connection = connect(settings, WORK_APP_NAME).await?;
    let outcome = apply_on_connection(&mut connection, migration).await;
    let _ = connection.close().await;
    outcome
}

async fn apply_on_connection(
    connection: &mut PgConnection,
    migration: &MigrationFile,
) -> Result<(), MigrateError> {
    let context = format!("migration {}", migration.version);
    let started = Instant::now();
    let mut transaction = connection
        .begin()
        .await
        .map_err(|source| database(&context, source))?;

    // 脚本与版本行同事务：脚本用 simple query（多语句），版本行用绑定参数。
    let script = sqlx::raw_sql(&migration.sql)
        .execute(&mut *transaction)
        .await;
    let duration_ms = i64::try_from(started.elapsed().as_millis()).unwrap_or(i64::MAX);
    let outcome = match script {
        Ok(_) => insert_version(&mut transaction, migration, duration_ms).await,
        Err(source) => Err(database(&context, source)),
    };

    match outcome {
        Ok(()) => {
            transaction
                .commit()
                .await
                .map_err(|source| database(&context, source))?;
            println!(
                "mall migrate: applied {} (checksum {}, {} ms)",
                migration.version, migration.checksum, duration_ms
            );
            Ok(())
        }
        Err(error) => {
            let _ = transaction.rollback().await;
            Err(error)
        }
    }
}

async fn insert_version(
    transaction: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    migration: &MigrationFile,
    duration_ms: i64,
) -> Result<(), MigrateError> {
    sqlx::query(INSERT_VERSION_SQL)
        .bind(&migration.version)
        .bind(&migration.checksum)
        .bind(duration_ms)
        .execute(&mut **transaction)
        .await
        .map(|_| ())
        .map_err(|source| database(&format!("record {}", migration.version), source))
}

async fn ensure_version_table(connection: &mut PgConnection) -> Result<(), MigrateError> {
    if scalar_bool(connection, VERSION_TABLE_EXISTS_SQL, "detect version table").await? {
        return Ok(());
    }
    let mut transaction = connection
        .begin()
        .await
        .map_err(|source| database("version table", source))?;
    match sqlx::raw_sql(VERSION_TABLE_SQL)
        .execute(&mut *transaction)
        .await
    {
        Ok(_) => transaction
            .commit()
            .await
            .map(|_| ())
            .map_err(|source| database("version table", source)),
        Err(source) => {
            let _ = transaction.rollback().await;
            Err(database("version table", source))
        }
    }
}

async fn read_applied(connection: &mut PgConnection) -> Result<Vec<AppliedVersion>, MigrateError> {
    if !scalar_bool(connection, VERSION_TABLE_EXISTS_SQL, "detect version table").await? {
        return Ok(Vec::new());
    }
    let rows = sqlx::query(SELECT_APPLIED_SQL)
        .fetch_all(&mut *connection)
        .await
        .map_err(|source| database("read applied migrations", source))?;
    let mut applied = Vec::with_capacity(rows.len());
    for row in rows {
        applied.push(AppliedVersion {
            version: row
                .try_get::<String, _>(0)
                .map_err(|source| database("read applied migrations", source))?,
            checksum: row
                .try_get::<String, _>(1)
                .map_err(|source| database("read applied migrations", source))?,
            applied_at: row
                .try_get::<String, _>(2)
                .map_err(|source| database("read applied migrations", source))?,
            applied_by: row
                .try_get::<String, _>(3)
                .map_err(|source| database("read applied migrations", source))?,
            duration_ms: row
                .try_get::<String, _>(4)
                .map_err(|source| database("read applied migrations", source))?,
        });
    }
    Ok(applied)
}

async fn check_schema_state(
    connection: &mut PgConnection,
    applied: usize,
) -> Result<(), MigrateError> {
    let mall_exists = scalar_bool(connection, MALL_SCHEMA_EXISTS_SQL, "detect mall schema").await?;
    if mall_exists && applied == 0 {
        return Err(MigrateError::UnregisteredSchema);
    }
    Ok(())
}

async fn try_lock(connection: &mut PgConnection) -> Result<bool, MigrateError> {
    scalar_bool(
        connection,
        &format!("SELECT pg_try_advisory_lock({ADVISORY_LOCK_KEY})"),
        "acquire advisory lock",
    )
    .await
}

async fn unlock(connection: &mut PgConnection) -> Result<(), MigrateError> {
    scalar_bool(
        connection,
        &format!("SELECT pg_advisory_unlock({ADVISORY_LOCK_KEY})"),
        "release advisory lock",
    )
    .await
    .map(|_| ())
}

async fn report(
    settings: &Settings,
    disk: &[MigrationFile],
    mode: MigrateMode,
) -> Result<(), MigrateError> {
    let mut connection = connect(settings, WORK_APP_NAME).await?;
    let outcome = report_on_connection(&mut connection, disk, mode).await;
    let _ = connection.close().await;
    outcome
}

async fn report_on_connection(
    connection: &mut PgConnection,
    disk: &[MigrationFile],
    mode: MigrateMode,
) -> Result<(), MigrateError> {
    let applied = read_applied(connection).await?;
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

async fn scalar_bool(
    connection: &mut PgConnection,
    sql: &str,
    context: &str,
) -> Result<bool, MigrateError> {
    sqlx::query_scalar::<_, bool>(sql)
        .fetch_one(&mut *connection)
        .await
        .map_err(|source| database(context, source))
}

fn hex_digest(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for byte in digest.iter() {
        out.push(HEX[(byte >> 4) as usize] as char);
        out.push(HEX[(byte & 0x0f) as usize] as char);
    }
    out
}

/// 读取迁移目录并校验：文件名、符号链接与目录内路径、编号从 0001 起连续、文件为 UTF-8、
/// 不得自带事务语句、不得引用 advisory lock 函数。
pub fn load_migrations(dir: &Path) -> Result<Vec<MigrationFile>, MigrateError> {
    let root = fs::canonicalize(dir).map_err(|source| MigrateError::Io {
        path: dir.to_path_buf(),
        source,
    })?;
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

        // SEC01-I002-04：lstat 判定符号链接并确认解析后的真实路径仍在迁移目录内。
        let metadata = fs::symlink_metadata(&path).map_err(|source| MigrateError::Io {
            path: path.clone(),
            source,
        })?;
        if metadata.file_type().is_symlink() {
            return Err(MigrateError::Symlink { name });
        }
        let resolved = fs::canonicalize(&path).map_err(|source| MigrateError::Io {
            path: path.clone(),
            source,
        })?;
        if !resolved.starts_with(&root) {
            return Err(MigrateError::OutsideDirectory { name, resolved });
        }

        let bytes = fs::read(&resolved).map_err(|source| MigrateError::Io {
            path: resolved.clone(),
            source,
        })?;
        let checksum = hex_digest(&bytes);
        let sql = String::from_utf8(bytes).map_err(|_| MigrateError::NotUtf8 {
            path: resolved.clone(),
        })?;

        if let Some(statement) = find_transaction_statements(&sql).into_iter().next() {
            return Err(MigrateError::TransactionStatement {
                version,
                keyword: statement.keyword,
                offset: statement.offset,
            });
        }
        if let Some(reference) = find_advisory_lock_references(&sql).into_iter().next() {
            return Err(MigrateError::AdvisoryLockReference {
                version,
                identifier: reference.identifier,
                offset: reference.offset,
            });
        }

        files.push(MigrationFile {
            number,
            version,
            path: resolved,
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

/// 静态拒绝迁移脚本中的 advisory lock 函数（`pg_advisory*` / `pg_try_advisory*`）。
///
/// 扫描原始文本，包含注释、字符串与 `$$` 引用体：这些位置同样可能执行解锁语句，
/// 而迁移锁握在专用连接上，脚本既不允许也不需要触碰它。
pub fn find_advisory_lock_references(sql: &str) -> Vec<AdvisoryLockReference> {
    let bytes = sql.as_bytes();
    let mut found = Vec::new();
    let mut pos = 0usize;
    while pos < bytes.len() {
        let byte = bytes[pos];
        if !(byte.is_ascii_alphabetic() || byte == b'_') {
            pos += 1;
            continue;
        }
        let start = pos;
        while pos < bytes.len() && (bytes[pos].is_ascii_alphanumeric() || bytes[pos] == b'_') {
            pos += 1;
        }
        let identifier = &sql[start..pos];
        let lower = identifier.to_ascii_lowercase();
        if lower.starts_with("pg_advisory") || lower.starts_with("pg_try_advisory") {
            found.push(AdvisoryLockReference {
                identifier: identifier.to_owned(),
                offset: start,
            });
        }
    }
    found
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

    fn baseline_path() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(Path::parent)
            .expect("workspace root")
            .join("db/migrations/0001_baseline_v1_3.sql")
    }

    #[test]
    fn checksum_matches_nist_sha256_vectors() {
        assert_eq!(
            hex_digest(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            hex_digest(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            hex_digest(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );
        assert_eq!(hex_digest(b"x").len(), 64);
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
        assert_eq!(files[0].checksum, hex_digest(b"CREATE TABLE a(id int);\n"));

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
    fn load_rejects_symlinked_entries() {
        let dir = temp_dir("symlink");
        let outside_dir = temp_dir("symlink-outside");
        let outside = outside_dir.join("outside.sql");
        fs::write(&outside, "CREATE TABLE t_outside(id int);\n").expect("write outside");
        std::os::unix::fs::symlink(&outside, dir.join("0001_link.sql")).expect("create symlink");

        match load_migrations(&dir) {
            Err(MigrateError::Symlink { name }) => assert_eq!(name, "0001_link.sql"),
            other => panic!("expected symlink error, got {other:?}"),
        }

        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&outside_dir);
    }

    #[test]
    fn load_rejects_files_referencing_advisory_locks() {
        let dir = temp_dir("advisory");
        fs::write(
            dir.join("0001_unlock.sql"),
            "CREATE TABLE a(id int);\nSELECT pg_advisory_unlock_all();\nSELECT pg_sleep(1);\n",
        )
        .expect("write");
        match load_migrations(&dir) {
            Err(MigrateError::AdvisoryLockReference {
                version,
                identifier,
                ..
            }) => {
                assert_eq!(version, "0001_unlock");
                assert_eq!(identifier, "pg_advisory_unlock_all");
            }
            other => panic!("expected advisory lock reference error, got {other:?}"),
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn advisory_lock_references_are_found_anywhere() {
        let cases = [
            "SELECT pg_advisory_unlock_all();",
            "select PG_ADVISORY_LOCK(1);",
            "SELECT pg_try_advisory_lock(1);",
            "-- pg_advisory_unlock_all()\nSELECT 1;",
            "DO $$ BEGIN PERFORM pg_advisory_unlock_all(); END $$;",
            "INSERT INTO t(note) VALUES ('pg_advisory_unlock_all()');",
        ];
        for sql in cases {
            assert_eq!(
                find_advisory_lock_references(sql).len(),
                1,
                "must reject: {sql}"
            );
        }
        assert!(find_advisory_lock_references("CREATE TABLE t(advisory_note text);").is_empty());
        assert!(find_advisory_lock_references("SELECT pg_sleep(1);").is_empty());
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
        assert_eq!(find_transaction_statements("SELECT 1; ROLLBACK;").len(), 1);
    }

    #[test]
    fn baseline_migration_file_is_clean() {
        let sql = fs::read_to_string(baseline_path()).expect("read baseline migration");
        assert!(
            find_transaction_statements(&sql).is_empty(),
            "found: {:?}",
            find_transaction_statements(&sql)
        );
        assert!(
            find_advisory_lock_references(&sql).is_empty(),
            "found: {:?}",
            find_advisory_lock_references(&sql)
        );
        assert!(sql.contains("CREATE SCHEMA mall;"));
        assert!(sql.contains("CREATE ROLE mall_command NOLOGIN;"));
    }

    #[test]
    fn config_errors_exit_with_code_two() {
        assert_eq!(MigrateError::Config("x".to_owned()).exit_code(), 2);
        assert_eq!(
            MigrateError::NonSocketHost {
                host: "127.0.0.1".to_owned()
            }
            .exit_code(),
            2
        );
        assert_eq!(MigrateError::UnregisteredSchema.exit_code(), 1);
        assert_eq!(
            MigrateError::LockUnavailable {
                key: ADVISORY_LOCK_KEY
            }
            .exit_code(),
            1
        );
        assert_eq!(MigrateError::ConnectTimeout { secs: 1 }.exit_code(), 1);
        assert_eq!(
            MigrateError::Symlink {
                name: "0001_link.sql".to_owned()
            }
            .exit_code(),
            1
        );
    }

    #[test]
    fn pgoptions_rejection_exits_non_zero_and_names_the_replacement() {
        let error = MigrateError::PgOptionsRejected;
        assert_eq!(error.exit_code(), 1);
        let text = error.to_string();
        assert!(text.contains("PGOPTIONS"), "text: {text}");
        assert!(text.contains("MALL_*_CONNECT_TIMEOUT_SECS"), "text: {text}");
        assert!(text.contains("迁移与校验不接受 PGOPTIONS"), "text: {text}");
    }
}
