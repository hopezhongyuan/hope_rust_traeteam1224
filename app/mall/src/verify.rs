//! `mall verify`：在**隔离空测试库**用测试超级用户执行 `B2B-Verify.sql`，随后做目录比对
//! （冻结口径：70 表 / 571 字段 / 7 角色 / 70 表 RLS 与 FORCE）。禁止在预发/生产执行。
//!
//! 退出码：
//! - `0` 通过（Verify 脚本成功且已自行 ROLLBACK，目录与期望清单逐项一致）
//! - `1` Verify 脚本执行失败（或连接/目录读取等运行期失败）
//! - `2` 配置错误（缺环境变量、非 Unix socket 主机等）
//! - `3` 目录不一致（脚本已通过，但表/字段/角色/RLS 与冻结期望清单不符）
//!
//! 事务边界：`B2B-Verify.sql` 自带 `BEGIN; ... ROLLBACK;`，本模块**不**再包裹事务，
//! 直接以 simple query 发送整段脚本；脚本成功即代表其内部已回滚，不残留测试数据。
//! 连接约束与 `mall migrate` 一致：本构建为 `sqlx tls-none`，只接受 Unix socket 目录。

use std::fmt;
use std::time::Duration;

use sqlx::postgres::{PgConnectOptions, PgConnection};
use sqlx::{ConnectOptions, Connection, Row};

/// 冻结的 PostgreSQL 主版本（D-06）。
const REQUIRED_SERVER_MAJOR: i64 = 17;
const DEFAULT_CONNECT_TIMEOUT_SECS: u64 = 300;
const VERIFY_APP_NAME: &str = "mall-verify";
const MAX_REPORTED_ISSUES: usize = 50;

/// 冻结原件（只读，由 `ops/ci/check-baseline.sh` 校验）；编译期嵌入，避免运行时路径歧义。
const VERIFY_SQL: &str = include_str!("../../../docs/baseline/BL-1/B2B-Verify.sql");
/// 期望目录清单（由 0001 基线迁移在 PostgreSQL 17 上生成，见 `db/verify/expected_catalog.txt`）。
const EXPECTED_CATALOG: &str = include_str!("../../../db/verify/expected_catalog.txt");

#[derive(Debug)]
pub enum VerifyError {
    Config(String),
    NonSocketHost {
        host: String,
    },
    ServerVersion {
        found: String,
        expected: i64,
    },
    ConnectTimeout {
        secs: u64,
    },
    Database {
        context: String,
        source: sqlx::Error,
    },
    ScriptFailed {
        source: sqlx::Error,
    },
    CatalogFixture {
        reason: String,
    },
    CatalogMismatch {
        issues: Vec<String>,
    },
}

impl VerifyError {
    pub fn exit_code(&self) -> i32 {
        match self {
            Self::Config(_) | Self::NonSocketHost { .. } => 2,
            Self::ServerVersion { .. }
            | Self::ConnectTimeout { .. }
            | Self::Database { .. }
            | Self::ScriptFailed { .. }
            | Self::CatalogFixture { .. } => 1,
            Self::CatalogMismatch { .. } => 3,
        }
    }
}

impl fmt::Display for VerifyError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Config(message) => write!(formatter, "configuration error: {message}"),
            Self::NonSocketHost { host } => write!(
                formatter,
                "refusing to connect to {host:?}: this build has no TLS backend (sqlx tls-none), \
                 so only a Unix socket directory is accepted (PGHOST must be an absolute path)"
            ),
            Self::ServerVersion { found, expected } => write!(
                formatter,
                "unsupported server version {found}: PostgreSQL major {expected} is frozen"
            ),
            Self::ConnectTimeout { secs } => {
                write!(formatter, "connect timed out after {secs}s")
            }
            Self::Database { context, source } => write!(formatter, "{context}: {source}"),
            Self::ScriptFailed { source } => {
                write!(formatter, "B2B-Verify.sql script failed: {source}")
            }
            Self::CatalogFixture { reason } => {
                write!(formatter, "embedded expected catalog is invalid: {reason}")
            }
            Self::CatalogMismatch { issues } => {
                write!(formatter, "catalog mismatch ({} issue(s)):", issues.len())?;
                for issue in issues.iter().take(MAX_REPORTED_ISSUES) {
                    write!(formatter, "\n  - {issue}")?;
                }
                if issues.len() > MAX_REPORTED_ISSUES {
                    write!(
                        formatter,
                        "\n  ... {} more issue(s)",
                        issues.len() - MAX_REPORTED_ISSUES
                    )?;
                }
                Ok(())
            }
        }
    }
}

impl std::error::Error for VerifyError {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExpectedCatalog {
    pub tables: Vec<String>,
    pub columns: Vec<String>,
    pub roles: Vec<String>,
    pub tables_count: usize,
    pub columns_count: usize,
    pub roles_count: usize,
    pub rls_enabled: usize,
    pub rls_forced: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RoleState {
    pub name: String,
    pub can_login: bool,
    pub superuser: bool,
    pub bypass_rls: bool,
    pub create_role: bool,
    pub create_db: bool,
    pub replication: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LiveCatalog {
    pub tables: Vec<String>,
    pub columns: Vec<String>,
    pub roles: Vec<RoleState>,
    pub rls_enabled: usize,
    pub rls_forced: usize,
    pub rls_issues: Vec<String>,
}

struct Settings {
    socket_dir: String,
    port: u16,
    user: String,
    database: String,
    password: Option<String>,
    connect_timeout: Duration,
}

pub async fn run() -> Result<(), VerifyError> {
    let settings = settings_from_env()?;
    let expected = parse_expected_catalog(EXPECTED_CATALOG)
        .map_err(|reason| VerifyError::CatalogFixture { reason })?;

    let mut connection = connect(&settings).await?;
    let outcome = verify_on_connection(&mut connection, &settings, &expected).await;
    let _ = connection.close().await;
    outcome
}

fn settings_from_env() -> Result<Settings, VerifyError> {
    let lookup = |key: &str| {
        std::env::var(key)
            .ok()
            .filter(|value| !value.trim().is_empty())
    };
    let socket_dir = required(&lookup, "PGHOST")?;
    if !socket_dir.starts_with('/') {
        return Err(VerifyError::NonSocketHost { host: socket_dir });
    }
    let database = required(&lookup, "PGDATABASE")?;
    let user = required(&lookup, "PGUSER")?;
    let port = match lookup("PGPORT") {
        Some(raw) => raw.parse::<u16>().map_err(|_| {
            VerifyError::Config("invalid key PGPORT: must be a port number".to_owned())
        })?,
        None => 5432,
    };
    let connect_timeout = match lookup("MALL_VERIFY_CONNECT_TIMEOUT_SECS") {
        Some(raw) => raw
            .parse::<u64>()
            .ok()
            .filter(|secs| *secs >= 1)
            .map(Duration::from_secs)
            .ok_or_else(|| {
                VerifyError::Config(
                    "invalid key MALL_VERIFY_CONNECT_TIMEOUT_SECS: must be a positive integer"
                        .to_owned(),
                )
            })?,
        None => Duration::from_secs(DEFAULT_CONNECT_TIMEOUT_SECS),
    };

    Ok(Settings {
        socket_dir,
        port,
        user,
        database,
        password: lookup("PGPASSWORD"),
        connect_timeout,
    })
}

fn required<F>(lookup: &F, key: &str) -> Result<String, VerifyError>
where
    F: Fn(&str) -> Option<String>,
{
    lookup(key).ok_or_else(|| VerifyError::Config(format!("missing required key {key}")))
}

fn database(context: &str, source: sqlx::Error) -> VerifyError {
    VerifyError::Database {
        context: context.to_owned(),
        source,
    }
}

async fn connect(settings: &Settings) -> Result<PgConnection, VerifyError> {
    let mut options = PgConnectOptions::new()
        .username(&settings.user)
        .database(&settings.database)
        .port(settings.port)
        .socket(&settings.socket_dir)
        .application_name(VERIFY_APP_NAME)
        .disable_statement_logging();
    if let Some(password) = &settings.password {
        options = options.password(password);
    }

    match tokio::time::timeout(
        settings.connect_timeout,
        PgConnection::connect_with(&options),
    )
    .await
    {
        Ok(Ok(connection)) => Ok(connection),
        Ok(Err(source)) => Err(database("connect", source)),
        Err(_) => Err(VerifyError::ConnectTimeout {
            secs: settings.connect_timeout.as_secs(),
        }),
    }
}

async fn verify_on_connection(
    connection: &mut PgConnection,
    settings: &Settings,
    expected: &ExpectedCatalog,
) -> Result<(), VerifyError> {
    let row = sqlx::query(
        "SELECT current_setting('server_version_num')::bigint, current_setting('server_version')",
    )
    .fetch_one(&mut *connection)
    .await
    .map_err(|source| database("read server version", source))?;
    let number = row
        .try_get::<i64, _>(0)
        .map_err(|source| database("read server version", source))?;
    let version = row
        .try_get::<String, _>(1)
        .map_err(|source| database("read server version", source))?;
    if number / 10_000 != REQUIRED_SERVER_MAJOR {
        return Err(VerifyError::ServerVersion {
            found: version,
            expected: REQUIRED_SERVER_MAJOR,
        });
    }

    println!(
        "mall verify: target host={} port={} database={} user={} server={}",
        settings.socket_dir, settings.port, settings.database, settings.user, version
    );

    // 脚本自带 BEGIN…ROLLBACK：直接用 simple query 整段执行，不包裹事务、不嵌套事务。
    if let Err(source) = sqlx::raw_sql(VERIFY_SQL).execute(&mut *connection).await {
        // 失败时脚本内事务可能处于 aborted 状态；连接随后关闭，这里尽力释放事务状态。
        let _ = sqlx::raw_sql("ROLLBACK").execute(&mut *connection).await;
        return Err(VerifyError::ScriptFailed { source });
    }
    println!("mall verify: B2B-Verify.sql passed and rolled back");

    let live = read_live_catalog(connection).await?;
    let issues = compare_catalogs(expected, &live);
    if !issues.is_empty() {
        return Err(VerifyError::CatalogMismatch { issues });
    }

    println!(
        "mall verify: OK ({} tables, {} columns, {} roles, {} RLS enabled+forced)",
        live.tables.len(),
        live.columns.len(),
        live.roles.len(),
        live.rls_enabled
    );
    Ok(())
}

async fn read_live_catalog(connection: &mut PgConnection) -> Result<LiveCatalog, VerifyError> {
    let tables = query_strings(
        connection,
        "SELECT c.relname FROM pg_class c \
         JOIN pg_namespace n ON n.oid = c.relnamespace \
         WHERE n.nspname = 'mall' AND c.relkind = 'r' ORDER BY c.relname",
        "read table catalog",
    )
    .await?;

    let columns = query_strings(
        connection,
        "SELECT c.relname || '.' || a.attname \
         FROM pg_class c \
         JOIN pg_namespace n ON n.oid = c.relnamespace \
         JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped \
         WHERE n.nspname = 'mall' AND c.relkind = 'r' \
         ORDER BY c.relname, a.attname",
        "read column catalog",
    )
    .await?;

    let rows = sqlx::query(
        "SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity \
         FROM pg_class c \
         JOIN pg_namespace n ON n.oid = c.relnamespace \
         WHERE n.nspname = 'mall' AND c.relkind = 'r' \
         ORDER BY c.relname",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read RLS flags", source))?;
    let mut rls_enabled = 0usize;
    let mut rls_forced = 0usize;
    let mut rls_issues = Vec::new();
    for row in rows {
        let name = row
            .try_get::<String, _>(0)
            .map_err(|source| database("read RLS flags", source))?;
        let enabled = row
            .try_get::<bool, _>(1)
            .map_err(|source| database("read RLS flags", source))?;
        let forced = row
            .try_get::<bool, _>(2)
            .map_err(|source| database("read RLS flags", source))?;
        if enabled {
            rls_enabled += 1;
        } else {
            rls_issues.push(format!("table mall.{name}: RLS is not enabled"));
        }
        if forced {
            rls_forced += 1;
        } else {
            rls_issues.push(format!("table mall.{name}: RLS is not forced"));
        }
    }

    let role_rows = sqlx::query(
        "SELECT rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication \
         FROM pg_roles WHERE rolname LIKE 'mall\\_%' ORDER BY rolname",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read mall roles", source))?;
    let mut roles = Vec::with_capacity(role_rows.len());
    for row in role_rows {
        roles.push(RoleState {
            name: row
                .try_get::<String, _>(0)
                .map_err(|source| database("read mall roles", source))?,
            can_login: row
                .try_get::<bool, _>(1)
                .map_err(|source| database("read mall roles", source))?,
            superuser: row
                .try_get::<bool, _>(2)
                .map_err(|source| database("read mall roles", source))?,
            bypass_rls: row
                .try_get::<bool, _>(3)
                .map_err(|source| database("read mall roles", source))?,
            create_role: row
                .try_get::<bool, _>(4)
                .map_err(|source| database("read mall roles", source))?,
            create_db: row
                .try_get::<bool, _>(5)
                .map_err(|source| database("read mall roles", source))?,
            replication: row
                .try_get::<bool, _>(6)
                .map_err(|source| database("read mall roles", source))?,
        });
    }

    Ok(LiveCatalog {
        tables,
        columns,
        roles,
        rls_enabled,
        rls_forced,
        rls_issues,
    })
}

async fn query_strings(
    connection: &mut PgConnection,
    sql: &str,
    context: &str,
) -> Result<Vec<String>, VerifyError> {
    let rows = sqlx::query(sql)
        .fetch_all(&mut *connection)
        .await
        .map_err(|source| database(context, source))?;
    let mut values = Vec::with_capacity(rows.len());
    for row in rows {
        values.push(
            row.try_get::<String, _>(0)
                .map_err(|source| database(context, source))?,
        );
    }
    Ok(values)
}

pub fn parse_expected_catalog(text: &str) -> Result<ExpectedCatalog, String> {
    let mut tables = Vec::new();
    let mut columns = Vec::new();
    let mut roles = Vec::new();
    let mut tables_count = None;
    let mut columns_count = None;
    let mut roles_count = None;
    let mut rls_enabled = None;
    let mut rls_forced = None;

    for (index, raw) in text.lines().enumerate() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let line_no = index + 1;
        let (key, value) = line
            .split_once(' ')
            .ok_or_else(|| format!("line {line_no}: expected '<key> <value>'"))?;
        match key {
            "tables" => tables_count = Some(parse_count(value, line_no)?),
            "columns" => columns_count = Some(parse_count(value, line_no)?),
            "roles" => roles_count = Some(parse_count(value, line_no)?),
            "rls_enabled" => rls_enabled = Some(parse_count(value, line_no)?),
            "rls_forced" => rls_forced = Some(parse_count(value, line_no)?),
            "role" => roles.push(value.to_owned()),
            "table" => tables.push(value.to_owned()),
            "column" => columns.push(value.to_owned()),
            other => return Err(format!("line {line_no}: unknown key {other:?}")),
        }
    }

    let tables_count = tables_count.ok_or_else(|| "missing 'tables' header".to_owned())?;
    let columns_count = columns_count.ok_or_else(|| "missing 'columns' header".to_owned())?;
    let roles_count = roles_count.ok_or_else(|| "missing 'roles' header".to_owned())?;
    let rls_enabled = rls_enabled.ok_or_else(|| "missing 'rls_enabled' header".to_owned())?;
    let rls_forced = rls_forced.ok_or_else(|| "missing 'rls_forced' header".to_owned())?;

    if tables_count != tables.len() {
        return Err(format!(
            "tables header {tables_count} does not match {} table entries",
            tables.len()
        ));
    }
    if columns_count != columns.len() {
        return Err(format!(
            "columns header {columns_count} does not match {} column entries",
            columns.len()
        ));
    }
    if roles_count != roles.len() {
        return Err(format!(
            "roles header {roles_count} does not match {} role entries",
            roles.len()
        ));
    }
    if rls_enabled != tables.len() || rls_forced != tables.len() {
        return Err(format!(
            "RLS headers ({rls_enabled}/{rls_forced}) must equal table count {}",
            tables.len()
        ));
    }

    Ok(ExpectedCatalog {
        tables,
        columns,
        roles,
        tables_count,
        columns_count,
        roles_count,
        rls_enabled,
        rls_forced,
    })
}

fn parse_count(value: &str, line_no: usize) -> Result<usize, String> {
    value
        .parse::<usize>()
        .map_err(|_| format!("line {line_no}: expected a non-negative integer, got {value:?}"))
}

pub fn compare_catalogs(expected: &ExpectedCatalog, live: &LiveCatalog) -> Vec<String> {
    let mut issues = Vec::new();

    if live.tables.len() != expected.tables_count {
        issues.push(format!(
            "table count: expected {}, found {}",
            expected.tables_count,
            live.tables.len()
        ));
    }
    diff_names("table", &expected.tables, &live.tables, &mut issues);

    if live.columns.len() != expected.columns_count {
        issues.push(format!(
            "column count: expected {}, found {}",
            expected.columns_count,
            live.columns.len()
        ));
    }
    diff_names("column", &expected.columns, &live.columns, &mut issues);

    if live.rls_enabled != expected.rls_enabled {
        issues.push(format!(
            "RLS enabled tables: expected {}, found {}",
            expected.rls_enabled, live.rls_enabled
        ));
    }
    if live.rls_forced != expected.rls_forced {
        issues.push(format!(
            "RLS forced tables: expected {}, found {}",
            expected.rls_forced, live.rls_forced
        ));
    }
    issues.extend(live.rls_issues.iter().cloned());

    let declared_roles = expected.roles_count;
    let live_expected_roles = live
        .roles
        .iter()
        .filter(|role| expected.roles.contains(&role.name))
        .count();
    if live_expected_roles != declared_roles {
        issues.push(format!(
            "role count: expected {declared_roles}, found {live_expected_roles}"
        ));
    }
    for role_name in &expected.roles {
        match live.roles.iter().find(|role| &role.name == role_name) {
            None => issues.push(format!("missing role: {role_name}")),
            Some(state) => {
                let mut forbidden = Vec::new();
                if state.can_login {
                    forbidden.push("LOGIN");
                }
                if state.superuser {
                    forbidden.push("SUPERUSER");
                }
                if state.bypass_rls {
                    forbidden.push("BYPASSRLS");
                }
                if state.create_role {
                    forbidden.push("CREATEROLE");
                }
                if state.create_db {
                    forbidden.push("CREATEDB");
                }
                if state.replication {
                    forbidden.push("REPLICATION");
                }
                if !forbidden.is_empty() {
                    issues.push(format!(
                        "role {role_name} has forbidden attributes: {}",
                        forbidden.join(", ")
                    ));
                }
            }
        }
    }
    for role in &live.roles {
        if !expected.roles.contains(&role.name) {
            issues.push(format!("unexpected role: {}", role.name));
        }
    }

    issues
}

fn diff_names(kind: &str, expected: &[String], live: &[String], issues: &mut Vec<String>) {
    for name in expected {
        if !live.contains(name) {
            issues.push(format!("missing {kind}: mall.{name}"));
        }
    }
    for name in live {
        if !expected.contains(name) {
            issues.push(format!("unexpected {kind}: mall.{name}"));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn live_from_expected(expected: &ExpectedCatalog) -> LiveCatalog {
        LiveCatalog {
            tables: expected.tables.clone(),
            columns: expected.columns.clone(),
            roles: expected
                .roles
                .iter()
                .map(|name| RoleState {
                    name: name.clone(),
                    can_login: false,
                    superuser: false,
                    bypass_rls: false,
                    create_role: false,
                    create_db: false,
                    replication: false,
                })
                .collect(),
            rls_enabled: expected.rls_enabled,
            rls_forced: expected.rls_forced,
            rls_issues: Vec::new(),
        }
    }

    #[test]
    fn embedded_expected_catalog_matches_frozen_counts() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        assert_eq!(expected.tables_count, 70);
        assert_eq!(expected.columns_count, 571);
        assert_eq!(expected.roles_count, 7);
        assert_eq!(expected.rls_enabled, 70);
        assert_eq!(expected.rls_forced, 70);
        assert_eq!(expected.tables.len(), 70);
        assert_eq!(expected.columns.len(), 571);
        assert_eq!(expected.roles.len(), 7);
    }

    #[test]
    fn embedded_verify_sql_is_the_baseline_script() {
        assert!(VERIFY_SQL.contains("BEGIN;"));
        assert!(VERIFY_SQL.contains("ROLLBACK;"));
        assert!(VERIFY_SQL.contains("SET LOCAL ROLE mall_command;"));
        assert!(VERIFY_SQL.contains("Run only in an isolated, empty test database"));
    }

    #[test]
    fn parse_rejects_inconsistent_headers_and_unknown_keys() {
        let broken = "tables 2\ntable a\ncolumns 0\nroles 0\nrls_enabled 1\nrls_forced 1\n";
        assert!(parse_expected_catalog(broken)
            .expect_err("count mismatch")
            .contains("tables header"));
        assert!(parse_expected_catalog("tables 1\nbogus x\n")
            .expect_err("unknown key")
            .contains("unknown key"));
        assert!(parse_expected_catalog("tables nope\n")
            .expect_err("bad number")
            .contains("non-negative integer"));
        assert!(parse_expected_catalog("")
            .expect_err("missing header")
            .contains("missing 'tables'"));
    }

    #[test]
    fn identical_catalog_yields_no_issues() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let live = live_from_expected(&expected);
        assert!(compare_catalogs(&expected, &live).is_empty());
    }

    #[test]
    fn renamed_column_is_reported_as_missing_and_unexpected() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        let target = "applications.business_profile".to_owned();
        let index = live
            .columns
            .iter()
            .position(|column| column == &target)
            .expect("column present");
        live.columns[index] = "applications.business_profile_broken".to_owned();
        // 列数不变也必须因名称不一致被检出。
        let issues = compare_catalogs(&expected, &live);
        assert_eq!(issues.len(), 2, "issues: {issues:?}");
        assert!(issues
            .iter()
            .any(|issue| issue.contains("missing column: mall.applications.business_profile")));
        assert!(issues
            .iter()
            .any(|issue| issue
                .contains("unexpected column: mall.applications.business_profile_broken")));
    }

    #[test]
    fn rls_role_and_table_differences_are_reported() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        live.tables.pop();
        live.rls_enabled -= 1;
        live.rls_forced -= 1;
        live.rls_issues
            .push("table mall.audit: RLS is not forced".to_owned());
        live.roles.retain(|role| role.name != "mall_jobs");
        live.roles[0].can_login = true;
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.iter().any(|issue| issue.contains("table count")));
        assert!(issues
            .iter()
            .any(|issue| issue.contains("RLS enabled tables")));
        assert!(issues
            .iter()
            .any(|issue| issue.contains("RLS forced tables")));
        assert!(issues.iter().any(|issue| issue.contains("missing table")));
        assert!(issues.iter().any(|issue| issue.contains("role count")));
        assert!(issues
            .iter()
            .any(|issue| issue.contains("missing role: mall_jobs")));
        assert!(issues
            .iter()
            .any(|issue| issue.contains("forbidden attributes: LOGIN")));
    }

    #[test]
    fn exit_codes_distinguish_pass_script_failure_and_catalog_mismatch() {
        assert_eq!(
            VerifyError::CatalogMismatch {
                issues: vec!["x".to_owned()]
            }
            .exit_code(),
            3
        );
        assert_eq!(
            VerifyError::Config("missing PGHOST".to_owned()).exit_code(),
            2
        );
        assert_eq!(
            VerifyError::NonSocketHost {
                host: "127.0.0.1".to_owned()
            }
            .exit_code(),
            2
        );
        assert_eq!(VerifyError::ConnectTimeout { secs: 1 }.exit_code(), 1);
        assert_eq!(
            VerifyError::ServerVersion {
                found: "16.0".to_owned(),
                expected: 17
            }
            .exit_code(),
            1
        );
    }

    #[test]
    fn mismatch_display_truncates_large_issue_lists() {
        let issues: Vec<String> = (0..(MAX_REPORTED_ISSUES + 2))
            .map(|index| format!("issue {index}"))
            .collect();
        let text = VerifyError::CatalogMismatch { issues }.to_string();
        assert!(text.contains("catalog mismatch (52 issue(s))"));
        assert!(text.contains("... 2 more issue(s)"));
    }
}
