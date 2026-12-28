//! `mall verify`：在**隔离空测试库**用测试超级用户执行 `B2B-Verify.sql`，随后做目录比对。
//!
//! 冻结口径（70 表 / 571 字段 / 7 角色 / 70 表 RLS 与 FORCE）之外，按冻结包 B.3/B.5.3
//! 与 DBA-01 v3/v4 复核意见进一步比对：
//! - 表/函数/schema 属主与含 owner 显式 ACL 的表级/列级/函数/schema 授权；
//! - 列类型/默认值、约束、策略全量定义、索引、触发器、函数定义；
//! - 全部非系统角色的全部记录属性（LOGIN/SUPERUSER/BYPASSRLS/CREATEROLE/CREATEDB/
//!   REPLICATION/INHERIT/CONNLIMIT/VALID UNTIL），预置 `pg_*` 角色用显式白名单排除；
//! - 全部涉及非系统角色的 `pg_auth_members` 成员关系（role/member/grantor 与
//!   admin/inherit/set 选项）；
//! - `pg_default_acl`。
//!
//! owner 别名（v4 收口 N-1）：仅当基线全部对象（表/函数/schema）属主一致且 live 全部对象
//! 属主一致等于同一个非应用角色时启用；映射后用不可碰撞的 owner 哨兵逐条精确比对 ACL，
//! 不以计数中性放行。低权限 CREATEROLE 执行者（owner=执行者）在严格满足“恰好 8 条
//! `mall_* → 执行者` 自动成员关系”时允许其自动成员关系（v4 收口 N-3），其余成员关系一律严格比对。
//!
//! 成员关系基线（I1-02 / 迁移 0002）：`db/verify/expected_catalog.txt` 记录 0002 建立的
//! 7 条 `mall_* → mall_app`（admin_option=false、inherit_option=false、set_option=true）。
//! role/member 与三个选项逐条严格比对；grantor 只允许一种差异——基线 grantor 为基线属主
//! （迁移执行者）且 live grantor 为合法环境角色（初始超级用户 / verify 连接角色 / 统一属主），
//! 跨环境迁移执行者不同不误报；多余、缺失、选项被改一律 exit 3。
//!
//! 覆盖范围：上述维度；不覆盖（登记后续项，v4 仅声明）：mall 内视图/序列、其它 schema 表、
//! 新 schema、扩展、角色其它属性（密码/rolconfig/注释等，N-2 已明确列出的属性除外）等。
//!
//! 比对连接固定 `SET LOCAL search_path = pg_catalog` 且所有 catalog 查询全 schema 限定，
//! 同一库在任意数据库级 `search_path` 下结论一致；SQL 文本规范化按词法区分字面量内外，
//! 字面量（单引号/E 字符串、双引号标识符、dollar-quoted 函数体）内空白一律不折叠。
//!
//! 退出码：`0` 通过；`1` Verify 脚本失败或运行期/清单夹具错误；`2` 配置错误；
//! `3` 目录不一致。`B2B-Verify.sql` 自带 `BEGIN; ... ROLLBACK;`，本模块不再包裹事务。

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::time::Duration;

use sqlx::postgres::{PgConnectOptions, PgConnection, PgRow};
use sqlx::{ConnectOptions, Connection, Row};

const REQUIRED_SERVER_MAJOR: i64 = 17;
const DEFAULT_CONNECT_TIMEOUT_SECS: u64 = 300;
const VERIFY_APP_NAME: &str = "mall-verify";
const MAX_REPORTED_ISSUES: usize = 50;

const VERIFY_SQL: &str = include_str!("../../../docs/baseline/BL-1/B2B-Verify.sql");
const EXPECTED_CATALOG: &str = include_str!("../../../db/verify/expected_catalog.txt");

/// 预置系统角色显式白名单（PostgreSQL 17 预定义角色）。基线不记录、成员关系仅当两端均为
/// 白名单角色时排除（如 initdb 默认的 `pg_* → pg_monitor` 内部关系）。
const SYSTEM_PREDEFINED_ROLES: &[&str] = &[
    "pg_monitor",
    "pg_read_all_settings",
    "pg_read_all_stats",
    "pg_stat_scan_tables",
    "pg_signal_backend",
    "pg_checkpoint",
    "pg_use_reserved_connections",
    "pg_read_server_files",
    "pg_write_server_files",
    "pg_execute_server_program",
    "pg_database_owner",
    "pg_read_all_data",
    "pg_write_all_data",
    "pg_create_subscription",
    "pg_maintain",
];

/// 属主 ACL 规范化哨兵：PostgreSQL 角色名不可能包含 NUL，清单解析也拒绝 NUL，故不会与真实角色碰撞。
const OWNER_SENTINEL: &str = "\u{0}owner";

/// 迁移创建的 `mall_*` 角色总数：0001 的 7 个业务角色 + 0002 的应用连接角色 `mall_app`。
/// 低权限 CREATEROLE 执行者会为其中每一个角色自动获得一条成员关系（PostgreSQL 17），
/// 条数必须恰好一致，缺条或多条都不放行。
const MIGRATION_CREATED_MALL_ROLES: usize = 8;

fn is_system_predefined_role(name: &str) -> bool {
    SYSTEM_PREDEFINED_ROLES.contains(&name)
}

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
            Self::Config(_)
            | Self::NonSocketHost { .. }
            | Self::PgOptionsRejected
            | Self::SessionIdentity { .. } => 2,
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
            Self::PgOptionsRejected => write!(
                formatter,
                "refusing to verify: the process environment sets PGOPTIONS; migrations and \
                 verification do not accept PGOPTIONS (startup options such as -c role=… or \
                 -c statement_timeout=… would silently change the authenticated identity or session \
                 GUCs), so no connection is opened and B2B-Verify.sql is not executed; use the \
                 tool's own MALL_*_CONNECT_TIMEOUT_SECS (MALL_MIGRATE_CONNECT_TIMEOUT_SECS / \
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
                "refusing to verify: session identity is not the authenticated role \
                 (session_user={session_user}, current_user={current_user}, role={role}, \
                 pg_stat_activity.usename={authenticated}); \
                 role switching via PGOPTIONS / SET ROLE / SET SESSION AUTHORIZATION is not allowed",
                authenticated = authenticated_user.as_deref().unwrap_or("NULL")
            ),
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

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ColumnDef {
    pub type_name: String,
    pub not_null: bool,
    pub default_expr: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConstraintDef {
    pub kind: String,
    pub definition: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PolicyDef {
    pub permissive: String,
    pub command: String,
    pub roles: String,
    pub using_expr: String,
    pub with_check_expr: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct TableGrant {
    pub table: String,
    pub grantee: String,
    pub privilege: String,
    pub grantable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct ColumnGrant {
    pub table: String,
    pub column: String,
    pub grantee: String,
    pub privilege: String,
    pub grantable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IndexDef {
    pub definition: String,
    pub unique: bool,
    pub primary: bool,
    pub valid: bool,
    pub ready: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TriggerDef {
    pub enabled: String,
    pub definition: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FunctionDef {
    pub owner: String,
    pub definition: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct FunctionGrant {
    pub function: String,
    pub grantee: String,
    pub privilege: String,
    pub grantable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct SchemaGrant {
    pub schema: String,
    pub grantee: String,
    pub privilege: String,
    pub grantable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct DefaultAcl {
    pub role: String,
    pub namespace: String,
    pub object_type: String,
    pub entries: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct RoleMembership {
    pub role: String,
    pub member: String,
    pub grantor: String,
    pub admin_option: bool,
    pub inherit_option: bool,
    pub set_option: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RoleDef {
    pub name: String,
    pub can_login: bool,
    pub superuser: bool,
    pub bypass_rls: bool,
    pub create_role: bool,
    pub create_db: bool,
    pub replication: bool,
    pub inherit: bool,
    pub conn_limit: i32,
    pub valid_until: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExpectedCatalog {
    pub tables: Vec<String>,
    pub table_owners: BTreeMap<String, String>,
    pub schema_owner: String,
    pub columns: BTreeMap<String, ColumnDef>,
    pub constraints: BTreeMap<String, ConstraintDef>,
    pub policies: BTreeMap<String, PolicyDef>,
    pub indexes: BTreeMap<String, IndexDef>,
    pub triggers: BTreeMap<String, TriggerDef>,
    pub functions: BTreeMap<String, FunctionDef>,
    pub table_grants: BTreeSet<TableGrant>,
    pub column_grants: BTreeSet<ColumnGrant>,
    pub function_grants: BTreeSet<FunctionGrant>,
    pub schema_grants: BTreeSet<SchemaGrant>,
    pub default_acls: BTreeSet<DefaultAcl>,
    pub role_memberships: BTreeSet<RoleMembership>,
    pub roles: BTreeMap<String, RoleDef>,
    pub tables_count: usize,
    pub table_owners_count: usize,
    pub schemas_count: usize,
    pub columns_count: usize,
    pub roles_count: usize,
    pub rls_enabled: usize,
    pub rls_forced: usize,
    pub constraints_count: usize,
    pub policies_count: usize,
    pub indexes_count: usize,
    pub triggers_count: usize,
    pub functions_count: usize,
    pub table_grants_count: usize,
    pub column_grants_count: usize,
    pub function_grants_count: usize,
    pub schema_grants_count: usize,
    pub default_acls_count: usize,
    pub role_memberships_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LiveCatalog {
    pub current_user: String,
    pub bootstrap_superuser: Option<String>,
    pub tables: Vec<String>,
    pub table_owners: BTreeMap<String, String>,
    pub schema_owner: String,
    pub columns: BTreeMap<String, ColumnDef>,
    pub constraints: BTreeMap<String, ConstraintDef>,
    pub policies: BTreeMap<String, PolicyDef>,
    pub indexes: BTreeMap<String, IndexDef>,
    pub triggers: BTreeMap<String, TriggerDef>,
    pub functions: BTreeMap<String, FunctionDef>,
    pub table_grants: BTreeSet<TableGrant>,
    pub column_grants: BTreeSet<ColumnGrant>,
    pub function_grants: BTreeSet<FunctionGrant>,
    pub schema_grants: BTreeSet<SchemaGrant>,
    pub default_acls: BTreeSet<DefaultAcl>,
    pub role_memberships: BTreeSet<RoleMembership>,
    pub roles: BTreeMap<String, RoleDef>,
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
    // 必须在读取任何配置、打开任何连接、执行 B2B-Verify.sql 之前拒绝。
    reject_pgoptions()?;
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
    // 兜底复核：任何建连路径都必须先确认进程环境没有 PGOPTIONS（run() 已在最前面拒绝过一次）。
    reject_pgoptions()?;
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

    let mut connection = match tokio::time::timeout(
        settings.connect_timeout,
        PgConnection::connect_with(&options),
    )
    .await
    {
        Ok(Ok(connection)) => connection,
        Ok(Err(source)) => return Err(database("connect", source)),
        Err(_) => {
            return Err(VerifyError::ConnectTimeout {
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
/// 只能追加、不能清空；`-c role=…` 会让目录读取与 owner 归一落到错误身份上（Security-01 实测）。
/// 这里不采用"删掉该环境变量后继续执行"的做法：`#[tokio::main]` 入口已拉起多线程运行时，多线程下改
/// 环境变量违反 std 契约（2024 edition 已标 `unsafe`），且会静默吞掉操作者通过 `PGOPTIONS` 传入的合法参数。
fn reject_pgoptions() -> Result<(), VerifyError> {
    if std::env::var_os("PGOPTIONS").is_some() {
        return Err(VerifyError::PgOptionsRejected);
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
/// 等于 `session_user`，否则 fail-closed（退出码 2；verify 只读，不产生任何变更）。
/// 非超级用户读取自己这一行 `pg_stat_activity` 不需要额外权限。
async fn ensure_session_identity(connection: &mut PgConnection) -> Result<(), VerifyError> {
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
        return Err(VerifyError::SessionIdentity {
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
            "verifier",
            "verifier",
            "none",
            Some("verifier")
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

async fn verify_on_connection(
    connection: &mut PgConnection,
    settings: &Settings,
    expected: &ExpectedCatalog,
) -> Result<(), VerifyError> {
    let row = sqlx::query(
        "SELECT pg_catalog.current_setting('server_version_num')::bigint, \
                pg_catalog.current_setting('server_version')",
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
        let _ = sqlx::raw_sql("ROLLBACK").execute(&mut *connection).await;
        return Err(VerifyError::ScriptFailed { source });
    }
    println!("mall verify: B2B-Verify.sql passed and rolled back");

    // 目录读取单独置于只读事务并 SET LOCAL search_path = pg_catalog，避免库级 search_path 影响反解析结果。
    sqlx::raw_sql("BEGIN")
        .execute(&mut *connection)
        .await
        .map_err(|source| database("begin catalog transaction", source))?;
    let read_result = read_live_with_fixed_search_path(&mut *connection).await;
    let rollback_result = sqlx::raw_sql("ROLLBACK").execute(&mut *connection).await;
    let live = match (read_result, rollback_result) {
        (Ok(live), Ok(_)) => live,
        (Err(error), _) => return Err(error),
        (Ok(_), Err(source)) => return Err(database("rollback catalog transaction", source)),
    };

    let normalization = normalize_catalog(expected, &live);
    let issues = compare_catalogs_with_normalization(expected, &live, &normalization);
    if !issues.is_empty() {
        return Err(VerifyError::CatalogMismatch { issues });
    }

    println!(
        "mall verify: OK ({} tables, {} columns, {} constraints, {} policies, {} roles, \
         {} RLS enabled+forced, {} table grants, {} column grants, {} indexes, {} triggers, \
         {} functions, {} function grants, {} schema grants, {} default ACLs, {} role memberships)",
        live.tables.len(),
        live.columns.len(),
        live.constraints.len(),
        live.policies.len(),
        normalization.normalized_roles.len(),
        live.rls_enabled,
        live.table_grants.len(),
        live.column_grants.len(),
        live.indexes.len(),
        live.triggers.len(),
        live.functions.len(),
        live.function_grants.len(),
        live.schema_grants.len(),
        live.default_acls.len(),
        normalization.effective_memberships.len()
    );
    Ok(())
}

async fn read_live_with_fixed_search_path(
    connection: &mut PgConnection,
) -> Result<LiveCatalog, VerifyError> {
    sqlx::raw_sql("SET LOCAL search_path = pg_catalog")
        .execute(&mut *connection)
        .await
        .map_err(|source| database("set local search_path", source))?;
    let row = sqlx::query("SELECT current_user::text")
        .fetch_one(&mut *connection)
        .await
        .map_err(|source| database("read current user", source))?;
    let current_user = row
        .try_get::<String, _>(0)
        .map_err(|source| database("read current user", source))?;
    read_live_catalog(connection, current_user).await
}

fn row_string(row: &PgRow, index: usize, context: &str) -> Result<String, VerifyError> {
    row.try_get::<String, _>(index)
        .map_err(|source| database(context, source))
}

fn row_bool(row: &PgRow, index: usize, context: &str) -> Result<bool, VerifyError> {
    row.try_get::<bool, _>(index)
        .map_err(|source| database(context, source))
}

async fn read_live_catalog(
    connection: &mut PgConnection,
    current_user: String,
) -> Result<LiveCatalog, VerifyError> {
    let tables = query_strings(
        connection,
        "SELECT c.relname FROM pg_catalog.pg_class c \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         WHERE n.nspname = 'mall' AND c.relkind = 'r' ORDER BY c.relname",
        "read table catalog",
    )
    .await?;

    let owner_rows = sqlx::query(
        "SELECT c.relname, r.rolname FROM pg_catalog.pg_class c \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         JOIN pg_catalog.pg_roles r ON r.oid = c.relowner \
         WHERE n.nspname = 'mall' AND c.relkind = 'r' ORDER BY c.relname",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read table owners", source))?;
    let mut table_owners = BTreeMap::new();
    for row in owner_rows {
        table_owners.insert(
            row_string(&row, 0, "read table owners")?,
            row_string(&row, 1, "read table owners")?,
        );
    }

    let schema_row = sqlx::query(
        "SELECT n.nspname, r.rolname FROM pg_catalog.pg_namespace n \
         JOIN pg_catalog.pg_roles r ON r.oid = n.nspowner WHERE n.nspname = 'mall'",
    )
    .fetch_optional(&mut *connection)
    .await
    .map_err(|source| database("read schema owner", source))?
    .ok_or_else(|| database("read schema owner", sqlx::Error::RowNotFound))?;
    let schema_owner = row_string(&schema_row, 1, "read schema owner")?;

    let column_rows = sqlx::query(
        "SELECT c.relname || '.' || a.attname, \
                pg_catalog.format_type(a.atttypid, a.atttypmod), \
                a.attnotnull, \
                coalesce(pg_catalog.pg_get_expr(d.adbin, d.adrelid), '') \
         FROM pg_catalog.pg_class c \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid \
           AND a.attnum > 0 AND NOT a.attisdropped \
         LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum \
         WHERE n.nspname = 'mall' AND c.relkind = 'r' \
         ORDER BY c.relname, a.attname",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read column catalog", source))?;
    let mut columns = BTreeMap::new();
    for row in column_rows {
        let key = row_string(&row, 0, "read column catalog")?;
        let raw_default = row_string(&row, 3, "read column catalog")?;
        columns.insert(
            key,
            ColumnDef {
                type_name: row_string(&row, 1, "read column catalog")?,
                not_null: row_bool(&row, 2, "read column catalog")?,
                default_expr: normalize_sql(&raw_default),
            },
        );
    }

    let constraint_rows = sqlx::query(
        "SELECT c.relname || '.' || con.conname, con.contype::text, \
                pg_catalog.pg_get_constraintdef(con.oid) \
         FROM pg_catalog.pg_constraint con \
         JOIN pg_catalog.pg_class c ON c.oid = con.conrelid \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         WHERE n.nspname = 'mall' AND c.relkind = 'r' \
         ORDER BY c.relname, con.conname",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read constraint catalog", source))?;
    let mut constraints = BTreeMap::new();
    for row in constraint_rows {
        let key = row_string(&row, 0, "read constraint catalog")?;
        let raw_definition = row_string(&row, 2, "read constraint catalog")?;
        constraints.insert(
            key,
            ConstraintDef {
                kind: row_string(&row, 1, "read constraint catalog")?,
                definition: normalize_sql(&raw_definition),
            },
        );
    }

    let policy_rows = sqlx::query(
        "SELECT tablename || '.' || policyname, permissive, cmd, \
                (SELECT pg_catalog.string_agg(u.role_name::text, ',' ORDER BY u.role_name::text) \
                 FROM pg_catalog.unnest(roles) AS u(role_name)), \
                coalesce(qual, ''), coalesce(with_check, '') \
         FROM pg_catalog.pg_policies \
         WHERE schemaname = 'mall' \
         ORDER BY tablename, policyname",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read policy catalog", source))?;
    let mut policies = BTreeMap::new();
    for row in policy_rows {
        let key = row_string(&row, 0, "read policy catalog")?;
        let raw_using = row_string(&row, 4, "read policy catalog")?;
        let raw_check = row_string(&row, 5, "read policy catalog")?;
        policies.insert(
            key,
            PolicyDef {
                permissive: row_string(&row, 1, "read policy catalog")?,
                command: row_string(&row, 2, "read policy catalog")?,
                roles: row_string(&row, 3, "read policy catalog")?,
                using_expr: normalize_sql(&raw_using),
                with_check_expr: normalize_sql(&raw_check),
            },
        );
    }

    let table_grant_rows = sqlx::query(
        "SELECT c.relname, \
                CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE coalesce(r.rolname, '<unknown>') END, \
                a.privilege_type, a.is_grantable \
         FROM pg_catalog.pg_class c \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) a \
         LEFT JOIN pg_catalog.pg_roles r ON r.oid = a.grantee \
         WHERE n.nspname = 'mall' AND c.relkind = 'r' \
         ORDER BY 1, 2, 3, 4",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read table ACL", source))?;
    let mut table_grants = BTreeSet::new();
    for row in table_grant_rows {
        table_grants.insert(TableGrant {
            table: row_string(&row, 0, "read table ACL")?,
            grantee: row_string(&row, 1, "read table ACL")?,
            privilege: row_string(&row, 2, "read table ACL")?,
            grantable: row_bool(&row, 3, "read table ACL")?,
        });
    }

    let column_grant_rows = sqlx::query(
        "SELECT c.relname, att.attname, \
                CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE coalesce(r.rolname, '<unknown>') END, \
                a.privilege_type, a.is_grantable \
         FROM pg_catalog.pg_attribute att \
         JOIN pg_catalog.pg_class c ON c.oid = att.attrelid \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a \
         LEFT JOIN pg_catalog.pg_roles r ON r.oid = a.grantee \
         WHERE n.nspname = 'mall' AND c.relkind = 'r' AND att.attnum > 0 \
           AND NOT att.attisdropped \
         ORDER BY 1, 2, 3, 4, 5",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read column ACL", source))?;
    let mut column_grants = BTreeSet::new();
    for row in column_grant_rows {
        column_grants.insert(ColumnGrant {
            table: row_string(&row, 0, "read column ACL")?,
            column: row_string(&row, 1, "read column ACL")?,
            grantee: row_string(&row, 2, "read column ACL")?,
            privilege: row_string(&row, 3, "read column ACL")?,
            grantable: row_bool(&row, 4, "read column ACL")?,
        });
    }

    let index_rows = sqlx::query(
        "SELECT tc.relname || '.' || ic.relname, pg_catalog.pg_get_indexdef(i.indexrelid), \
                i.indisunique, i.indisprimary, i.indisvalid, i.indisready \
         FROM pg_catalog.pg_index i \
         JOIN pg_catalog.pg_class ic ON ic.oid = i.indexrelid \
         JOIN pg_catalog.pg_class tc ON tc.oid = i.indrelid \
         JOIN pg_catalog.pg_namespace n ON n.oid = tc.relnamespace \
         WHERE n.nspname = 'mall' AND tc.relkind = 'r' \
         ORDER BY tc.relname, ic.relname",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read index catalog", source))?;
    let mut indexes = BTreeMap::new();
    for row in index_rows {
        let key = row_string(&row, 0, "read index catalog")?;
        let raw_definition = row_string(&row, 1, "read index catalog")?;
        indexes.insert(
            key,
            IndexDef {
                definition: normalize_sql(&raw_definition),
                unique: row_bool(&row, 2, "read index catalog")?,
                primary: row_bool(&row, 3, "read index catalog")?,
                valid: row_bool(&row, 4, "read index catalog")?,
                ready: row_bool(&row, 5, "read index catalog")?,
            },
        );
    }

    let trigger_rows = sqlx::query(
        "SELECT c.relname || '.' || t.tgname, t.tgenabled::text, \
                pg_catalog.pg_get_triggerdef(t.oid) \
         FROM pg_catalog.pg_trigger t \
         JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
         WHERE n.nspname = 'mall' AND NOT t.tgisinternal \
         ORDER BY c.relname, t.tgname",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read trigger catalog", source))?;
    let mut triggers = BTreeMap::new();
    for row in trigger_rows {
        let key = row_string(&row, 0, "read trigger catalog")?;
        let raw_definition = row_string(&row, 2, "read trigger catalog")?;
        triggers.insert(
            key,
            TriggerDef {
                enabled: row_string(&row, 1, "read trigger catalog")?,
                definition: normalize_sql(&raw_definition),
            },
        );
    }

    let function_rows = sqlx::query(
        "SELECT p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')', \
                r.rolname, pg_catalog.pg_get_functiondef(p.oid) \
         FROM pg_catalog.pg_proc p \
         JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace \
         JOIN pg_catalog.pg_roles r ON r.oid = p.proowner \
         WHERE n.nspname = 'mall' \
         ORDER BY 1",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read function catalog", source))?;
    let mut functions = BTreeMap::new();
    for row in function_rows {
        let key = row_string(&row, 0, "read function catalog")?;
        let raw_definition = row_string(&row, 2, "read function catalog")?;
        functions.insert(
            key,
            FunctionDef {
                owner: row_string(&row, 1, "read function catalog")?,
                definition: normalize_sql(&raw_definition),
            },
        );
    }

    let function_grant_rows = sqlx::query(
        "SELECT p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')', \
                CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE coalesce(r.rolname, '<unknown>') END, \
                a.privilege_type, a.is_grantable \
         FROM pg_catalog.pg_proc p \
         JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace \
         CROSS JOIN LATERAL pg_catalog.aclexplode(p.proacl) a \
         LEFT JOIN pg_catalog.pg_roles r ON r.oid = a.grantee \
         WHERE n.nspname = 'mall' \
         ORDER BY 1, 2, 3, 4",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read function ACL", source))?;
    let mut function_grants = BTreeSet::new();
    for row in function_grant_rows {
        function_grants.insert(FunctionGrant {
            function: row_string(&row, 0, "read function ACL")?,
            grantee: row_string(&row, 1, "read function ACL")?,
            privilege: row_string(&row, 2, "read function ACL")?,
            grantable: row_bool(&row, 3, "read function ACL")?,
        });
    }

    let schema_grant_rows = sqlx::query(
        "SELECT n.nspname, \
                CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE coalesce(r.rolname, '<unknown>') END, \
                a.privilege_type, a.is_grantable \
         FROM pg_catalog.pg_namespace n \
         CROSS JOIN LATERAL pg_catalog.aclexplode(n.nspacl) a \
         LEFT JOIN pg_catalog.pg_roles r ON r.oid = a.grantee \
         WHERE n.nspname = 'mall' \
         ORDER BY 1, 2, 3, 4",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read schema ACL", source))?;
    let mut schema_grants = BTreeSet::new();
    for row in schema_grant_rows {
        schema_grants.insert(SchemaGrant {
            schema: row_string(&row, 0, "read schema ACL")?,
            grantee: row_string(&row, 1, "read schema ACL")?,
            privilege: row_string(&row, 2, "read schema ACL")?,
            grantable: row_bool(&row, 3, "read schema ACL")?,
        });
    }

    let default_acl_rows = sqlx::query(
        "SELECT r.rolname, coalesce(n.nspname, '-'), d.defaclobjtype::text, \
                coalesce((SELECT pg_catalog.string_agg( \
                    coalesce(gr.rolname, 'PUBLIC') || ':' || x.privilege_type || ':' || \
                    CASE WHEN x.is_grantable THEN 'true' ELSE 'false' END, \
                    ',' ORDER BY coalesce(gr.rolname, 'PUBLIC'), x.privilege_type, x.is_grantable) \
                 FROM pg_catalog.aclexplode(d.defaclacl) AS x \
                 LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = x.grantee), '-') \
         FROM pg_catalog.pg_default_acl d \
         JOIN pg_catalog.pg_roles r ON r.oid = d.defaclrole \
         LEFT JOIN pg_catalog.pg_namespace n ON n.oid = d.defaclnamespace \
         ORDER BY 1, 2, 3",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read default ACL", source))?;
    let mut default_acls = BTreeSet::new();
    for row in default_acl_rows {
        default_acls.insert(DefaultAcl {
            role: row_string(&row, 0, "read default ACL")?,
            namespace: row_string(&row, 1, "read default ACL")?,
            object_type: row_string(&row, 2, "read default ACL")?,
            entries: row_string(&row, 3, "read default ACL")?,
        });
    }

    let membership_rows = sqlx::query(
        "SELECT gr.rolname, mr.rolname, gor.rolname, am.admin_option, \
                am.inherit_option, am.set_option \
         FROM pg_catalog.pg_auth_members am \
         JOIN pg_catalog.pg_roles gr ON gr.oid = am.roleid \
         JOIN pg_catalog.pg_roles mr ON mr.oid = am.member \
         JOIN pg_catalog.pg_roles gor ON gor.oid = am.grantor \
         ORDER BY 1, 2, 3, 4, 5, 6",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read role memberships", source))?;
    let mut role_memberships = BTreeSet::new();
    for row in membership_rows {
        let role = row_string(&row, 0, "read role memberships")?;
        let member = row_string(&row, 1, "read role memberships")?;
        // 记录全部涉及非预置系统角色的成员关系（role 或 member 至少一端不是白名单角色）。
        if is_system_predefined_role(&role) && is_system_predefined_role(&member) {
            continue;
        }
        role_memberships.insert(RoleMembership {
            role,
            member,
            grantor: row_string(&row, 2, "read role memberships")?,
            admin_option: row_bool(&row, 3, "read role memberships")?,
            inherit_option: row_bool(&row, 4, "read role memberships")?,
            set_option: row_bool(&row, 5, "read role memberships")?,
        });
    }

    let rows = sqlx::query(
        "SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity \
         FROM pg_catalog.pg_class c \
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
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
        let name = row_string(&row, 0, "read RLS flags")?;
        let enabled = row_bool(&row, 1, "read RLS flags")?;
        let forced = row_bool(&row, 2, "read RLS flags")?;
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
        "SELECT rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, \
                rolcreatedb, rolreplication, rolinherit, rolconnlimit, \
                coalesce(to_char(rolvaliduntil AT TIME ZONE 'UTC', \
                    'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"'), '-') \
         FROM pg_catalog.pg_roles ORDER BY rolname",
    )
    .fetch_all(&mut *connection)
    .await
    .map_err(|source| database("read roles", source))?;
    let mut roles = BTreeMap::new();
    for row in role_rows {
        let name = row_string(&row, 0, "read roles")?;
        if is_system_predefined_role(&name) {
            continue;
        }
        roles.insert(
            name.clone(),
            RoleDef {
                name,
                can_login: row_bool(&row, 1, "read roles")?,
                superuser: row_bool(&row, 2, "read roles")?,
                bypass_rls: row_bool(&row, 3, "read roles")?,
                create_role: row_bool(&row, 4, "read roles")?,
                create_db: row_bool(&row, 5, "read roles")?,
                replication: row_bool(&row, 6, "read roles")?,
                inherit: row_bool(&row, 7, "read roles")?,
                conn_limit: row
                    .try_get::<i32, _>(8)
                    .map_err(|source| database("read roles", source))?,
                valid_until: row_string(&row, 9, "read roles")?,
            },
        );
    }

    let bootstrap_superuser =
        sqlx::query("SELECT rolname FROM pg_catalog.pg_roles WHERE oid = 10 AND rolsuper")
            .fetch_optional(&mut *connection)
            .await
            .map_err(|source| database("read bootstrap superuser", source))?
            .map(|row| row_string(&row, 0, "read bootstrap superuser"))
            .transpose()?;

    Ok(LiveCatalog {
        current_user,
        bootstrap_superuser,
        tables,
        table_owners,
        schema_owner,
        columns,
        constraints,
        policies,
        indexes,
        triggers,
        functions,
        table_grants,
        column_grants,
        function_grants,
        schema_grants,
        default_acls,
        role_memberships,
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
        values.push(row_string(&row, 0, context)?);
    }
    Ok(values)
}

fn decode_field(value: &str, line_no: usize, field: &str) -> Result<String, String> {
    if value.contains('\0') {
        return Err(format!("line {line_no}: {field} contains a NUL byte"));
    }
    let mut decoded = String::with_capacity(value.len());
    let mut chars = value.chars();
    while let Some(ch) = chars.next() {
        if ch != '\\' {
            decoded.push(ch);
            continue;
        }
        match chars.next() {
            Some('\\') => decoded.push('\\'),
            Some('n') => decoded.push('\n'),
            Some('r') => decoded.push('\r'),
            Some('t') => decoded.push('\t'),
            Some(other) => {
                return Err(format!(
                    "line {line_no}: {field} has invalid escape \\{other}"
                ))
            }
            None => {
                return Err(format!(
                    "line {line_no}: {field} ends with a dangling backslash"
                ))
            }
        }
    }
    Ok(decoded)
}

fn decode_expr(value: &str, line_no: usize, field: &str) -> Result<String, String> {
    if value == "-" {
        Ok(String::new())
    } else {
        decode_field(value, line_no, field)
    }
}

fn expect_fields(parts: &[&str], expected: usize, line_no: usize, key: &str) -> Result<(), String> {
    if parts.len() == expected {
        Ok(())
    } else {
        Err(format!(
            "line {line_no}: {key} expects {expected} fields, got {}",
            parts.len()
        ))
    }
}

fn parse_bool(value: &str, line_no: usize, field: &str) -> Result<bool, String> {
    match value {
        "true" => Ok(true),
        "false" => Ok(false),
        other => Err(format!(
            "line {line_no}: {field} must be true/false, got {other:?}"
        )),
    }
}

fn parse_count(value: &str, line_no: usize) -> Result<usize, String> {
    value
        .parse::<usize>()
        .map_err(|_| format!("line {line_no}: expected a non-negative integer, got {value:?}"))
}

fn parse_i32(value: &str, line_no: usize, field: &str) -> Result<i32, String> {
    value
        .parse::<i32>()
        .map_err(|_| format!("line {line_no}: {field} expects an integer, got {value:?}"))
}

fn set_header(
    headers: &mut BTreeMap<&'static str, usize>,
    key: &'static str,
    value: &str,
    line_no: usize,
) -> Result<(), String> {
    let parsed = parse_count(value, line_no)?;
    if headers.insert(key, parsed).is_some() {
        return Err(format!("line {line_no}: duplicate header {key:?}"));
    }
    Ok(())
}

pub fn parse_expected_catalog(text: &str) -> Result<ExpectedCatalog, String> {
    let mut headers = BTreeMap::new();
    let mut tables: Vec<String> = Vec::new();
    let mut table_owners = BTreeMap::new();
    let mut schema_owner: Option<String> = None;
    let mut columns = BTreeMap::new();
    let mut constraints = BTreeMap::new();
    let mut policies = BTreeMap::new();
    let mut indexes = BTreeMap::new();
    let mut triggers = BTreeMap::new();
    let mut functions = BTreeMap::new();
    let mut table_grants = BTreeSet::new();
    let mut column_grants = BTreeSet::new();
    let mut function_grants = BTreeSet::new();
    let mut schema_grants = BTreeSet::new();
    let mut default_acls = BTreeSet::new();
    let mut role_memberships = BTreeSet::new();
    let mut roles = BTreeMap::new();

    for (index, raw) in text.lines().enumerate() {
        let line = raw.trim_end_matches('\r');
        if line.trim().is_empty() || line.starts_with('#') {
            continue;
        }
        let line_no = index + 1;
        let parts: Vec<&str> = line.split('\t').collect();
        match parts[0] {
            "tables" => {
                expect_fields(&parts, 2, line_no, "tables")?;
                set_header(&mut headers, "tables", parts[1], line_no)?;
            }
            "table_owners" => {
                expect_fields(&parts, 2, line_no, "table_owners")?;
                set_header(&mut headers, "table_owners", parts[1], line_no)?;
            }
            "schemas" => {
                expect_fields(&parts, 2, line_no, "schemas")?;
                set_header(&mut headers, "schemas", parts[1], line_no)?;
            }
            "columns" => {
                expect_fields(&parts, 2, line_no, "columns")?;
                set_header(&mut headers, "columns", parts[1], line_no)?;
            }
            "roles" => {
                expect_fields(&parts, 2, line_no, "roles")?;
                set_header(&mut headers, "roles", parts[1], line_no)?;
            }
            "rls_enabled" => {
                expect_fields(&parts, 2, line_no, "rls_enabled")?;
                set_header(&mut headers, "rls_enabled", parts[1], line_no)?;
            }
            "rls_forced" => {
                expect_fields(&parts, 2, line_no, "rls_forced")?;
                set_header(&mut headers, "rls_forced", parts[1], line_no)?;
            }
            "constraints" => {
                expect_fields(&parts, 2, line_no, "constraints")?;
                set_header(&mut headers, "constraints", parts[1], line_no)?;
            }
            "policies" => {
                expect_fields(&parts, 2, line_no, "policies")?;
                set_header(&mut headers, "policies", parts[1], line_no)?;
            }
            "table_grants" => {
                expect_fields(&parts, 2, line_no, "table_grants")?;
                set_header(&mut headers, "table_grants", parts[1], line_no)?;
            }
            "column_grants" => {
                expect_fields(&parts, 2, line_no, "column_grants")?;
                set_header(&mut headers, "column_grants", parts[1], line_no)?;
            }
            "indexes" => {
                expect_fields(&parts, 2, line_no, "indexes")?;
                set_header(&mut headers, "indexes", parts[1], line_no)?;
            }
            "triggers" => {
                expect_fields(&parts, 2, line_no, "triggers")?;
                set_header(&mut headers, "triggers", parts[1], line_no)?;
            }
            "functions" => {
                expect_fields(&parts, 2, line_no, "functions")?;
                set_header(&mut headers, "functions", parts[1], line_no)?;
            }
            "function_grants" => {
                expect_fields(&parts, 2, line_no, "function_grants")?;
                set_header(&mut headers, "function_grants", parts[1], line_no)?;
            }
            "schema_grants" => {
                expect_fields(&parts, 2, line_no, "schema_grants")?;
                set_header(&mut headers, "schema_grants", parts[1], line_no)?;
            }
            "default_acls" => {
                expect_fields(&parts, 2, line_no, "default_acls")?;
                set_header(&mut headers, "default_acls", parts[1], line_no)?;
            }
            "role_memberships" => {
                expect_fields(&parts, 2, line_no, "role_memberships")?;
                set_header(&mut headers, "role_memberships", parts[1], line_no)?;
            }
            "role" => {
                expect_fields(&parts, 11, line_no, "role")?;
                let name = decode_field(parts[1], line_no, "role name")?;
                let role = RoleDef {
                    name: name.clone(),
                    can_login: parse_bool(parts[2], line_no, "role can_login")?,
                    superuser: parse_bool(parts[3], line_no, "role superuser")?,
                    bypass_rls: parse_bool(parts[4], line_no, "role bypass_rls")?,
                    create_role: parse_bool(parts[5], line_no, "role create_role")?,
                    create_db: parse_bool(parts[6], line_no, "role create_db")?,
                    replication: parse_bool(parts[7], line_no, "role replication")?,
                    inherit: parse_bool(parts[8], line_no, "role inherit")?,
                    conn_limit: parse_i32(parts[9], line_no, "role conn_limit")?,
                    valid_until: decode_field(parts[10], line_no, "role valid_until")?,
                };
                if roles.insert(name.clone(), role).is_some() {
                    return Err(format!("line {line_no}: duplicate role {name:?}"));
                }
            }
            "table" => {
                expect_fields(&parts, 2, line_no, "table")?;
                let name = decode_field(parts[1], line_no, "table name")?;
                if tables.contains(&name) {
                    return Err(format!("line {line_no}: duplicate table {name:?}"));
                }
                tables.push(name);
            }
            "table_owner" => {
                expect_fields(&parts, 3, line_no, "table_owner")?;
                let table = decode_field(parts[1], line_no, "table_owner table")?;
                let owner = decode_field(parts[2], line_no, "table_owner owner")?;
                if table_owners.insert(table.clone(), owner).is_some() {
                    return Err(format!(
                        "line {line_no}: duplicate table_owner for {table:?}"
                    ));
                }
            }
            "schema" => {
                expect_fields(&parts, 3, line_no, "schema")?;
                let name = decode_field(parts[1], line_no, "schema name")?;
                let owner = decode_field(parts[2], line_no, "schema owner")?;
                if name != "mall" {
                    return Err(format!(
                        "line {line_no}: unsupported schema {name:?} (only mall)"
                    ));
                }
                if schema_owner.is_some() {
                    return Err(format!("line {line_no}: duplicate schema row"));
                }
                schema_owner = Some(owner);
            }
            "column" => {
                expect_fields(&parts, 5, line_no, "column")?;
                let key = decode_field(parts[1], line_no, "column key")?;
                let column = ColumnDef {
                    type_name: decode_field(parts[2], line_no, "column type")?,
                    not_null: parse_bool(parts[3], line_no, "column not_null")?,
                    default_expr: decode_expr(parts[4], line_no, "column default")?,
                };
                if columns.insert(key.clone(), column).is_some() {
                    return Err(format!("line {line_no}: duplicate column {key:?}"));
                }
            }
            "constraint" => {
                expect_fields(&parts, 4, line_no, "constraint")?;
                let key = decode_field(parts[1], line_no, "constraint key")?;
                let constraint = ConstraintDef {
                    kind: decode_field(parts[2], line_no, "constraint kind")?,
                    definition: decode_field(parts[3], line_no, "constraint definition")?,
                };
                if constraints.insert(key.clone(), constraint).is_some() {
                    return Err(format!("line {line_no}: duplicate constraint {key:?}"));
                }
            }
            "policy" => {
                expect_fields(&parts, 7, line_no, "policy")?;
                let key = decode_field(parts[1], line_no, "policy key")?;
                let policy = PolicyDef {
                    permissive: decode_field(parts[2], line_no, "policy permissive")?,
                    command: decode_field(parts[3], line_no, "policy command")?,
                    roles: decode_field(parts[4], line_no, "policy roles")?,
                    using_expr: decode_expr(parts[5], line_no, "policy using")?,
                    with_check_expr: decode_expr(parts[6], line_no, "policy with_check")?,
                };
                if policies.insert(key.clone(), policy).is_some() {
                    return Err(format!("line {line_no}: duplicate policy {key:?}"));
                }
            }
            "table_grant" => {
                expect_fields(&parts, 5, line_no, "table_grant")?;
                let grant = TableGrant {
                    table: decode_field(parts[1], line_no, "table_grant table")?,
                    grantee: decode_field(parts[2], line_no, "table_grant grantee")?,
                    privilege: decode_field(parts[3], line_no, "table_grant privilege")?,
                    grantable: parse_bool(parts[4], line_no, "table_grant grantable")?,
                };
                if !table_grants.insert(grant) {
                    return Err(format!("line {line_no}: duplicate table_grant"));
                }
            }
            "column_grant" => {
                expect_fields(&parts, 6, line_no, "column_grant")?;
                let grant = ColumnGrant {
                    table: decode_field(parts[1], line_no, "column_grant table")?,
                    column: decode_field(parts[2], line_no, "column_grant column")?,
                    grantee: decode_field(parts[3], line_no, "column_grant grantee")?,
                    privilege: decode_field(parts[4], line_no, "column_grant privilege")?,
                    grantable: parse_bool(parts[5], line_no, "column_grant grantable")?,
                };
                if !column_grants.insert(grant) {
                    return Err(format!("line {line_no}: duplicate column_grant"));
                }
            }
            "index" => {
                expect_fields(&parts, 7, line_no, "index")?;
                let key = decode_field(parts[1], line_no, "index key")?;
                let index = IndexDef {
                    definition: decode_field(parts[2], line_no, "index definition")?,
                    unique: parse_bool(parts[3], line_no, "index unique")?,
                    primary: parse_bool(parts[4], line_no, "index primary")?,
                    valid: parse_bool(parts[5], line_no, "index valid")?,
                    ready: parse_bool(parts[6], line_no, "index ready")?,
                };
                if indexes.insert(key.clone(), index).is_some() {
                    return Err(format!("line {line_no}: duplicate index {key:?}"));
                }
            }
            "trigger" => {
                expect_fields(&parts, 4, line_no, "trigger")?;
                let key = decode_field(parts[1], line_no, "trigger key")?;
                let trigger = TriggerDef {
                    enabled: decode_field(parts[2], line_no, "trigger enabled")?,
                    definition: decode_field(parts[3], line_no, "trigger definition")?,
                };
                if triggers.insert(key.clone(), trigger).is_some() {
                    return Err(format!("line {line_no}: duplicate trigger {key:?}"));
                }
            }
            "function" => {
                expect_fields(&parts, 4, line_no, "function")?;
                let key = decode_field(parts[1], line_no, "function key")?;
                let function = FunctionDef {
                    owner: decode_field(parts[2], line_no, "function owner")?,
                    definition: decode_field(parts[3], line_no, "function definition")?,
                };
                if functions.insert(key.clone(), function).is_some() {
                    return Err(format!("line {line_no}: duplicate function {key:?}"));
                }
            }
            "function_grant" => {
                expect_fields(&parts, 5, line_no, "function_grant")?;
                let grant = FunctionGrant {
                    function: decode_field(parts[1], line_no, "function_grant function")?,
                    grantee: decode_field(parts[2], line_no, "function_grant grantee")?,
                    privilege: decode_field(parts[3], line_no, "function_grant privilege")?,
                    grantable: parse_bool(parts[4], line_no, "function_grant grantable")?,
                };
                if !function_grants.insert(grant) {
                    return Err(format!("line {line_no}: duplicate function_grant"));
                }
            }
            "schema_grant" => {
                expect_fields(&parts, 5, line_no, "schema_grant")?;
                let grant = SchemaGrant {
                    schema: decode_field(parts[1], line_no, "schema_grant schema")?,
                    grantee: decode_field(parts[2], line_no, "schema_grant grantee")?,
                    privilege: decode_field(parts[3], line_no, "schema_grant privilege")?,
                    grantable: parse_bool(parts[4], line_no, "schema_grant grantable")?,
                };
                if !schema_grants.insert(grant) {
                    return Err(format!("line {line_no}: duplicate schema_grant"));
                }
            }
            "default_acl" => {
                expect_fields(&parts, 5, line_no, "default_acl")?;
                let acl = DefaultAcl {
                    role: decode_field(parts[1], line_no, "default_acl role")?,
                    namespace: decode_field(parts[2], line_no, "default_acl namespace")?,
                    object_type: decode_field(parts[3], line_no, "default_acl object_type")?,
                    entries: decode_field(parts[4], line_no, "default_acl entries")?,
                };
                if !default_acls.insert(acl) {
                    return Err(format!("line {line_no}: duplicate default_acl"));
                }
            }
            "role_membership" => {
                expect_fields(&parts, 7, line_no, "role_membership")?;
                let membership = RoleMembership {
                    role: decode_field(parts[1], line_no, "role_membership role")?,
                    member: decode_field(parts[2], line_no, "role_membership member")?,
                    grantor: decode_field(parts[3], line_no, "role_membership grantor")?,
                    admin_option: parse_bool(parts[4], line_no, "role_membership admin_option")?,
                    inherit_option: parse_bool(
                        parts[5],
                        line_no,
                        "role_membership inherit_option",
                    )?,
                    set_option: parse_bool(parts[6], line_no, "role_membership set_option")?,
                };
                if !role_memberships.insert(membership) {
                    return Err(format!("line {line_no}: duplicate role_membership"));
                }
            }
            other => return Err(format!("line {line_no}: unknown key {other:?}")),
        }
    }

    let mut header = |key: &'static str| -> Result<usize, String> {
        headers
            .remove(key)
            .ok_or_else(|| format!("missing '{key}' header"))
    };
    let tables_count = header("tables")?;
    let table_owners_count = header("table_owners")?;
    let schemas_count = header("schemas")?;
    let columns_count = header("columns")?;
    let roles_count = header("roles")?;
    let rls_enabled = header("rls_enabled")?;
    let rls_forced = header("rls_forced")?;
    let constraints_count = header("constraints")?;
    let policies_count = header("policies")?;
    let table_grants_count = header("table_grants")?;
    let column_grants_count = header("column_grants")?;
    let indexes_count = header("indexes")?;
    let triggers_count = header("triggers")?;
    let functions_count = header("functions")?;
    let function_grants_count = header("function_grants")?;
    let schema_grants_count = header("schema_grants")?;
    let default_acls_count = header("default_acls")?;
    let role_memberships_count = header("role_memberships")?;
    if let Some((key, _)) = headers.iter().next() {
        return Err(format!("unexpected header {key:?}"));
    }

    let schema_owner = schema_owner.ok_or_else(|| "missing 'schema' row".to_owned())?;
    if schemas_count != 1 {
        return Err(format!(
            "schemas header {schemas_count} must equal 1 (mall)"
        ));
    }
    if tables_count != tables.len() {
        return Err(format!(
            "tables header {tables_count} does not match {} table entries",
            tables.len()
        ));
    }
    if table_owners_count != table_owners.len() {
        return Err(format!(
            "table_owners header {table_owners_count} does not match {} owner entries",
            table_owners.len()
        ));
    }
    for table in &tables {
        if !table_owners.contains_key(table) {
            return Err(format!("missing table_owner entry for table {table:?}"));
        }
    }
    for table in table_owners.keys() {
        if !tables.contains(table) {
            return Err(format!("table_owner references unknown table {table:?}"));
        }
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
    if constraints_count != constraints.len() {
        return Err(format!(
            "constraints header {constraints_count} does not match {} constraint entries",
            constraints.len()
        ));
    }
    if policies_count != policies.len() {
        return Err(format!(
            "policies header {policies_count} does not match {} policy entries",
            policies.len()
        ));
    }
    if indexes_count != indexes.len() {
        return Err(format!(
            "indexes header {indexes_count} does not match {} index entries",
            indexes.len()
        ));
    }
    if triggers_count != triggers.len() {
        return Err(format!(
            "triggers header {triggers_count} does not match {} trigger entries",
            triggers.len()
        ));
    }
    if functions_count != functions.len() {
        return Err(format!(
            "functions header {functions_count} does not match {} function entries",
            functions.len()
        ));
    }
    if table_grants_count != table_grants.len() {
        return Err(format!(
            "table_grants header {table_grants_count} does not match {} table grant entries",
            table_grants.len()
        ));
    }
    if column_grants_count != column_grants.len() {
        return Err(format!(
            "column_grants header {column_grants_count} does not match {} column grant entries",
            column_grants.len()
        ));
    }
    if function_grants_count != function_grants.len() {
        return Err(format!(
            "function_grants header {function_grants_count} does not match {} function grant entries",
            function_grants.len()
        ));
    }
    if schema_grants_count != schema_grants.len() {
        return Err(format!(
            "schema_grants header {schema_grants_count} does not match {} schema grant entries",
            schema_grants.len()
        ));
    }
    if default_acls_count != default_acls.len() {
        return Err(format!(
            "default_acls header {default_acls_count} does not match {} default ACL entries",
            default_acls.len()
        ));
    }
    if role_memberships_count != role_memberships.len() {
        return Err(format!(
            "role_memberships header {role_memberships_count} does not match {} role membership entries",
            role_memberships.len()
        ));
    }

    Ok(ExpectedCatalog {
        tables,
        table_owners,
        schema_owner,
        columns,
        constraints,
        policies,
        indexes,
        triggers,
        functions,
        table_grants,
        column_grants,
        function_grants,
        schema_grants,
        default_acls,
        role_memberships,
        roles,
        tables_count,
        table_owners_count,
        schemas_count,
        columns_count,
        roles_count,
        rls_enabled,
        rls_forced,
        constraints_count,
        policies_count,
        indexes_count,
        triggers_count,
        functions_count,
        table_grants_count,
        column_grants_count,
        function_grants_count,
        schema_grants_count,
        default_acls_count,
        role_memberships_count,
    })
}

#[derive(Debug, Clone)]
struct CatalogNormalization {
    /// 仅在基线全部对象属主一致且 live 全部对象属主一致等于同一个允许角色时启用。
    owner_alias: Option<String>,
    normalized_roles: BTreeMap<String, RoleDef>,
    effective_memberships: BTreeSet<RoleMembership>,
    /// 合法环境角色（初始超级用户 / verify 连接角色 / 统一属主）：成员关系 grantor 的唯一容许差异。
    env_grantors: BTreeSet<String>,
}

fn expected_owners_uniform(expected: &ExpectedCatalog) -> bool {
    expected
        .table_owners
        .values()
        .chain(expected.functions.values().map(|function| &function.owner))
        .all(|owner| owner == &expected.schema_owner)
}

fn uniform_live_owner(live: &LiveCatalog) -> Option<String> {
    let owner = &live.schema_owner;
    let tables_uniform = live
        .table_owners
        .values()
        .all(|table_owner| table_owner == owner);
    let functions_uniform = live
        .functions
        .values()
        .all(|function| &function.owner == owner);
    if tables_uniform && functions_uniform {
        Some(owner.clone())
    } else {
        None
    }
}

fn owner_alias_live_owner(expected: &ExpectedCatalog, live: &LiveCatalog) -> Option<String> {
    if !expected_owners_uniform(expected) {
        return None;
    }
    let live_owner = uniform_live_owner(live)?;
    if is_system_predefined_role(&live_owner) {
        return None;
    }
    // 应用角色（mall_*）不得借别名整体接管属主。
    if live_owner != expected.schema_owner && expected.roles.contains_key(&live_owner) {
        return None;
    }
    Some(live_owner)
}

fn owner_matches(
    expected_owner: &str,
    live_owner: &str,
    alias: Option<&str>,
    expected_baseline_owner: &str,
) -> bool {
    if expected_owner == live_owner {
        return true;
    }
    matches!(alias, Some(alias_owner)
        if expected_owner == expected_baseline_owner && live_owner == alias_owner)
}

fn canonicalize_grantee(grantee: &str, owner_role: Option<&str>) -> String {
    match owner_role {
        Some(owner) if grantee == owner => OWNER_SENTINEL.to_owned(),
        _ => grantee.to_owned(),
    }
}

fn role_attributes_equal(left: &RoleDef, right: &RoleDef) -> bool {
    left.can_login == right.can_login
        && left.superuser == right.superuser
        && left.bypass_rls == right.bypass_rls
        && left.create_role == right.create_role
        && left.create_db == right.create_db
        && left.replication == right.replication
        && left.inherit == right.inherit
        && left.conn_limit == right.conn_limit
        && left.valid_until == right.valid_until
}

fn auto_membership_shape_match(
    membership: &RoleMembership,
    executor: &str,
    bootstrap_superuser: Option<&str>,
    dba_shape: bool,
) -> bool {
    if membership.member != executor || membership.inherit_option || membership.set_option {
        return false;
    }
    if dba_shape {
        membership.grantor == executor && !membership.admin_option
    } else {
        bootstrap_superuser == Some(membership.grantor.as_str()) && membership.admin_option
    }
}

/// 低权限 CREATEROLE 执行者（非超级用户且 CREATE ROLE，owner=执行者）在 PostgreSQL 17
/// 创建 8 个 mall_* 角色（0001 的 7 个业务角色 + 0002 的 mall_app）时会自动获得成员关系；
/// 仅当 live 恰好存在 8 条完整自动形态（member=执行者、inherit_option=false、
/// set_option=false；grantor=初始超级用户且 admin_option=true，或 DBA-01 描述的
/// grantor=执行者且 admin_option=false）时才允许排除。
fn allowed_auto_memberships(
    expected: &ExpectedCatalog,
    live: &LiveCatalog,
    live_owner: &str,
) -> BTreeSet<RoleMembership> {
    let empty = BTreeSet::new();
    if live_owner == expected.schema_owner {
        return empty;
    }
    let Some(owner_role) = live.roles.get(live_owner) else {
        return empty;
    };
    if owner_role.superuser || !owner_role.create_role {
        return empty;
    }
    let auto_roles: BTreeSet<&str> = expected
        .roles
        .keys()
        .filter(|name| name.as_str() != expected.schema_owner && name.starts_with("mall_"))
        .map(String::as_str)
        .collect();
    if auto_roles.len() != MIGRATION_CREATED_MALL_ROLES {
        return empty;
    }
    for dba_shape in [false, true] {
        let matched: BTreeSet<RoleMembership> = live
            .role_memberships
            .iter()
            .filter(|membership| {
                auto_roles.contains(membership.role.as_str())
                    && auto_membership_shape_match(
                        membership,
                        live_owner,
                        live.bootstrap_superuser.as_deref(),
                        dba_shape,
                    )
            })
            .cloned()
            .collect();
        let roles: BTreeSet<&str> = matched
            .iter()
            .map(|membership| membership.role.as_str())
            .collect();
        if matched.len() == auto_roles.len() && roles.len() == auto_roles.len() {
            return matched;
        }
    }
    empty
}

fn normalize_catalog(expected: &ExpectedCatalog, live: &LiveCatalog) -> CatalogNormalization {
    let owner_alias = owner_alias_live_owner(expected, live);
    let mut env_live_roles = BTreeSet::new();
    if let Some(name) = &live.bootstrap_superuser {
        env_live_roles.insert(name.clone());
    }
    env_live_roles.insert(live.current_user.clone());
    if let Some(name) = uniform_live_owner(live) {
        env_live_roles.insert(name);
    }

    let mut normalized_roles = BTreeMap::new();
    for (name, role) in &live.roles {
        if expected.roles.contains_key(name) || !env_live_roles.contains(name) {
            normalized_roles.insert(name.clone(), role.clone());
        }
    }
    if !normalized_roles.contains_key(&expected.schema_owner) {
        if let Some(expected_env) = expected.roles.get(&expected.schema_owner) {
            if let Some(matched_role) = env_live_roles.iter().find_map(|name| {
                live.roles
                    .get(name)
                    .filter(|role| role_attributes_equal(role, expected_env))
                    .cloned()
            }) {
                let mut role = matched_role;
                role.name = expected.schema_owner.clone();
                normalized_roles.insert(expected.schema_owner.clone(), role);
            }
        }
    }

    let mut effective_memberships = live.role_memberships.clone();
    if let Some(live_owner) = &owner_alias {
        for membership in allowed_auto_memberships(expected, live, live_owner) {
            effective_memberships.remove(&membership);
        }
    }

    CatalogNormalization {
        owner_alias,
        normalized_roles,
        effective_memberships,
        env_grantors: env_live_roles,
    }
}

/// 成员关系逐条匹配：role/member 与 admin/inherit/set 三个选项必须完全一致；
/// grantor 只允许一种差异——基线 grantor 为基线属主（迁移执行者）且 live grantor 为
/// 合法环境角色，避免不同环境迁移执行者不同造成误报。任何其它 grantor 差异一律不匹配。
fn membership_matches(
    expected: &RoleMembership,
    live: &RoleMembership,
    env_grantors: &BTreeSet<String>,
    baseline_owner: &str,
) -> bool {
    if expected.role != live.role
        || expected.member != live.member
        || expected.admin_option != live.admin_option
        || expected.inherit_option != live.inherit_option
        || expected.set_option != live.set_option
    {
        return false;
    }
    expected.grantor == live.grantor
        || (expected.grantor == baseline_owner && env_grantors.contains(&live.grantor))
}

#[cfg(test)]
pub fn compare_catalogs(expected: &ExpectedCatalog, live: &LiveCatalog) -> Vec<String> {
    let normalization = normalize_catalog(expected, live);
    compare_catalogs_with_normalization(expected, live, &normalization)
}

fn compare_catalogs_with_normalization(
    expected: &ExpectedCatalog,
    live: &LiveCatalog,
    normalization: &CatalogNormalization,
) -> Vec<String> {
    let mut issues = Vec::new();
    let alias = normalization.owner_alias.as_deref();

    if live.tables.len() != expected.tables_count {
        issues.push(format!(
            "table count: expected {}, found {}",
            expected.tables_count,
            live.tables.len()
        ));
    }
    diff_names("table", &expected.tables, &live.tables, &mut issues);
    for (table, expected_owner) in &expected.table_owners {
        match live.table_owners.get(table) {
            None => issues.push(format!("missing table owner: mall.{table}")),
            Some(live_owner) => {
                if !owner_matches(expected_owner, live_owner, alias, &expected.schema_owner) {
                    issues.push(format!(
                        "table owner changed: mall.{table}: expected {expected_owner}, found {live_owner}"
                    ));
                }
            }
        }
    }
    for table in live.table_owners.keys() {
        if !expected.table_owners.contains_key(table) {
            issues.push(format!("unexpected table owner: mall.{table}"));
        }
    }
    if !owner_matches(
        &expected.schema_owner,
        &live.schema_owner,
        alias,
        &expected.schema_owner,
    ) {
        issues.push(format!(
            "schema owner changed: mall: expected {}, found {}",
            expected.schema_owner, live.schema_owner
        ));
    }

    if live.columns.len() != expected.columns_count {
        issues.push(format!(
            "column count: expected {}, found {}",
            expected.columns_count,
            live.columns.len()
        ));
    }
    compare_columns(&expected.columns, &live.columns, &mut issues);

    if live.constraints.len() != expected.constraints_count {
        issues.push(format!(
            "constraint count: expected {}, found {}",
            expected.constraints_count,
            live.constraints.len()
        ));
    }
    compare_constraints(&expected.constraints, &live.constraints, &mut issues);

    if live.policies.len() != expected.policies_count {
        issues.push(format!(
            "policy count: expected {}, found {}",
            expected.policies_count,
            live.policies.len()
        ));
    }
    compare_policies(&expected.policies, &live.policies, &mut issues);

    if live.indexes.len() != expected.indexes_count {
        issues.push(format!(
            "index count: expected {}, found {}",
            expected.indexes_count,
            live.indexes.len()
        ));
    }
    compare_indexes(&expected.indexes, &live.indexes, &mut issues);

    if live.triggers.len() != expected.triggers_count {
        issues.push(format!(
            "trigger count: expected {}, found {}",
            expected.triggers_count,
            live.triggers.len()
        ));
    }
    compare_triggers(&expected.triggers, &live.triggers, &mut issues);

    if live.functions.len() != expected.functions_count {
        issues.push(format!(
            "function count: expected {}, found {}",
            expected.functions_count,
            live.functions.len()
        ));
    }
    compare_functions(
        &expected.functions,
        &live.functions,
        alias,
        &expected.schema_owner,
        &mut issues,
    );

    if live.table_grants.len() != expected.table_grants_count {
        issues.push(format!(
            "table grant count: expected {}, found {}",
            expected.table_grants_count,
            live.table_grants.len()
        ));
    }
    let expected_table_grants: BTreeSet<TableGrant> = expected
        .table_grants
        .iter()
        .map(|grant| {
            let owner_role = alias.map(|_| {
                expected
                    .table_owners
                    .get(&grant.table)
                    .map(String::as_str)
                    .unwrap_or(expected.schema_owner.as_str())
            });
            TableGrant {
                grantee: canonicalize_grantee(&grant.grantee, owner_role),
                ..grant.clone()
            }
        })
        .collect();
    let live_table_grants: BTreeSet<TableGrant> = live
        .table_grants
        .iter()
        .map(|grant| TableGrant {
            grantee: canonicalize_grantee(&grant.grantee, alias),
            ..grant.clone()
        })
        .collect();
    for grant in &expected_table_grants {
        if !live_table_grants.contains(grant) {
            issues.push(format!(
                "missing table grant: {}",
                describe_table_grant(grant, &expected.schema_owner)
            ));
        }
    }
    for grant in &live_table_grants {
        if !expected_table_grants.contains(grant) {
            issues.push(format!(
                "unexpected table grant: {}",
                describe_table_grant(grant, alias.unwrap_or(&live.schema_owner))
            ));
        }
    }

    if live.column_grants.len() != expected.column_grants_count {
        issues.push(format!(
            "column grant count: expected {}, found {}",
            expected.column_grants_count,
            live.column_grants.len()
        ));
    }
    let expected_column_grants: BTreeSet<ColumnGrant> = expected
        .column_grants
        .iter()
        .map(|grant| {
            let owner_role = alias.map(|_| {
                expected
                    .table_owners
                    .get(&grant.table)
                    .map(String::as_str)
                    .unwrap_or(expected.schema_owner.as_str())
            });
            ColumnGrant {
                grantee: canonicalize_grantee(&grant.grantee, owner_role),
                ..grant.clone()
            }
        })
        .collect();
    let live_column_grants: BTreeSet<ColumnGrant> = live
        .column_grants
        .iter()
        .map(|grant| ColumnGrant {
            grantee: canonicalize_grantee(&grant.grantee, alias),
            ..grant.clone()
        })
        .collect();
    for grant in &expected_column_grants {
        if !live_column_grants.contains(grant) {
            issues.push(format!(
                "missing column grant: {}",
                describe_column_grant(grant, &expected.schema_owner)
            ));
        }
    }
    for grant in &live_column_grants {
        if !expected_column_grants.contains(grant) {
            issues.push(format!(
                "unexpected column grant: {}",
                describe_column_grant(grant, alias.unwrap_or(&live.schema_owner))
            ));
        }
    }

    if live.function_grants.len() != expected.function_grants_count {
        issues.push(format!(
            "function grant count: expected {}, found {}",
            expected.function_grants_count,
            live.function_grants.len()
        ));
    }
    let expected_function_grants: BTreeSet<FunctionGrant> = expected
        .function_grants
        .iter()
        .map(|grant| {
            let owner_role = alias.map(|_| {
                expected
                    .functions
                    .get(&grant.function)
                    .map(|function| function.owner.as_str())
                    .unwrap_or(expected.schema_owner.as_str())
            });
            FunctionGrant {
                grantee: canonicalize_grantee(&grant.grantee, owner_role),
                ..grant.clone()
            }
        })
        .collect();
    let live_function_grants: BTreeSet<FunctionGrant> = live
        .function_grants
        .iter()
        .map(|grant| FunctionGrant {
            grantee: canonicalize_grantee(&grant.grantee, alias),
            ..grant.clone()
        })
        .collect();
    for grant in &expected_function_grants {
        if !live_function_grants.contains(grant) {
            issues.push(format!(
                "missing function grant: {}",
                describe_function_grant(grant, &expected.schema_owner)
            ));
        }
    }
    for grant in &live_function_grants {
        if !expected_function_grants.contains(grant) {
            issues.push(format!(
                "unexpected function grant: {}",
                describe_function_grant(grant, alias.unwrap_or(&live.schema_owner))
            ));
        }
    }

    if live.schema_grants.len() != expected.schema_grants_count {
        issues.push(format!(
            "schema grant count: expected {}, found {}",
            expected.schema_grants_count,
            live.schema_grants.len()
        ));
    }
    let expected_schema_grants: BTreeSet<SchemaGrant> = expected
        .schema_grants
        .iter()
        .map(|grant| SchemaGrant {
            grantee: canonicalize_grantee(
                &grant.grantee,
                alias.map(|_| expected.schema_owner.as_str()),
            ),
            ..grant.clone()
        })
        .collect();
    let live_schema_grants: BTreeSet<SchemaGrant> = live
        .schema_grants
        .iter()
        .map(|grant| SchemaGrant {
            grantee: canonicalize_grantee(&grant.grantee, alias),
            ..grant.clone()
        })
        .collect();
    for grant in &expected_schema_grants {
        if !live_schema_grants.contains(grant) {
            issues.push(format!(
                "missing schema grant: {}",
                describe_schema_grant(grant, &expected.schema_owner)
            ));
        }
    }
    for grant in &live_schema_grants {
        if !expected_schema_grants.contains(grant) {
            issues.push(format!(
                "unexpected schema grant: {}",
                describe_schema_grant(grant, alias.unwrap_or(&live.schema_owner))
            ));
        }
    }

    if live.default_acls.len() != expected.default_acls_count {
        issues.push(format!(
            "default ACL count: expected {}, found {}",
            expected.default_acls_count,
            live.default_acls.len()
        ));
    }
    for acl in &expected.default_acls {
        if !live.default_acls.contains(acl) {
            issues.push(format!(
                "missing default ACL: {}",
                describe_default_acl(acl)
            ));
        }
    }
    for acl in &live.default_acls {
        if !expected.default_acls.contains(acl) {
            issues.push(format!(
                "unexpected default ACL: {}",
                describe_default_acl(acl)
            ));
        }
    }

    if normalization.effective_memberships.len() != expected.role_memberships_count {
        issues.push(format!(
            "role membership count: expected {}, found {}",
            expected.role_memberships_count,
            normalization.effective_memberships.len()
        ));
    }
    // 逐条一对一匹配：每条基线成员关系必须恰好消费一条 live 行（计数一致时不留多余行），
    // 因此多余、缺失与选项/角色篡改都会被报出，且不会因 grantor 归一而吞掉重复行。
    let mut unmatched_live: Vec<&RoleMembership> =
        normalization.effective_memberships.iter().collect();
    for membership in &expected.role_memberships {
        let matched = unmatched_live.iter().position(|live| {
            membership_matches(
                membership,
                live,
                &normalization.env_grantors,
                &expected.schema_owner,
            )
        });
        match matched {
            Some(index) => {
                unmatched_live.remove(index);
            }
            None => issues.push(format!(
                "missing role membership: {}",
                describe_role_membership(membership)
            )),
        }
    }
    for membership in unmatched_live {
        issues.push(format!(
            "unexpected role membership: {}",
            describe_role_membership(membership)
        ));
    }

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

    if normalization.normalized_roles.len() != expected.roles_count {
        issues.push(format!(
            "role count: expected {}, found {}",
            expected.roles_count,
            normalization.normalized_roles.len()
        ));
    }
    for (name, expected_role) in &expected.roles {
        match normalization.normalized_roles.get(name) {
            None => issues.push(format!("missing role: {name}")),
            Some(live_role) => {
                let mut diffs = Vec::new();
                let flags = [
                    ("login", expected_role.can_login, live_role.can_login),
                    ("superuser", expected_role.superuser, live_role.superuser),
                    ("bypassrls", expected_role.bypass_rls, live_role.bypass_rls),
                    (
                        "createrole",
                        expected_role.create_role,
                        live_role.create_role,
                    ),
                    ("createdb", expected_role.create_db, live_role.create_db),
                    (
                        "replication",
                        expected_role.replication,
                        live_role.replication,
                    ),
                    ("inherit", expected_role.inherit, live_role.inherit),
                ];
                for (flag, expected_value, live_value) in flags {
                    if expected_value != live_value {
                        diffs.push(format!(
                            "{flag}: expected {expected_value}, found {live_value}"
                        ));
                    }
                }
                if expected_role.conn_limit != live_role.conn_limit {
                    diffs.push(format!(
                        "connlimit: expected {}, found {}",
                        expected_role.conn_limit, live_role.conn_limit
                    ));
                }
                if expected_role.valid_until != live_role.valid_until {
                    diffs.push(format!(
                        "valid_until: expected {}, found {}",
                        expected_role.valid_until, live_role.valid_until
                    ));
                }
                if !diffs.is_empty() {
                    issues.push(format!(
                        "role {name} attributes changed: {}",
                        diffs.join("; ")
                    ));
                }
            }
        }
    }
    for name in normalization.normalized_roles.keys() {
        if !expected.roles.contains_key(name) {
            issues.push(format!("unexpected role: {name}"));
        }
    }

    issues
}

fn compare_columns(
    expected: &BTreeMap<String, ColumnDef>,
    live: &BTreeMap<String, ColumnDef>,
    issues: &mut Vec<String>,
) {
    for (key, expected_def) in expected {
        match live.get(key) {
            None => issues.push(format!("missing column: mall.{key}")),
            Some(live_def) => {
                if expected_def.type_name != live_def.type_name {
                    issues.push(format!(
                        "column type changed: mall.{key}: expected {}, found {}",
                        expected_def.type_name, live_def.type_name
                    ));
                }
                if expected_def.not_null != live_def.not_null {
                    issues.push(format!(
                        "column nullability changed: mall.{key}: expected not_null={}, found not_null={}",
                        expected_def.not_null, live_def.not_null
                    ));
                }
                if expected_def.default_expr != live_def.default_expr {
                    issues.push(format!(
                        "column default changed: mall.{key}: expected {}, found {}",
                        display_expr(&expected_def.default_expr),
                        display_expr(&live_def.default_expr)
                    ));
                }
            }
        }
    }
    for key in live.keys() {
        if !expected.contains_key(key) {
            issues.push(format!("unexpected column: mall.{key}"));
        }
    }
}

fn compare_constraints(
    expected: &BTreeMap<String, ConstraintDef>,
    live: &BTreeMap<String, ConstraintDef>,
    issues: &mut Vec<String>,
) {
    for (key, expected_def) in expected {
        match live.get(key) {
            None => issues.push(format!("missing constraint: mall.{key}")),
            Some(live_def) => {
                if expected_def.kind != live_def.kind {
                    issues.push(format!(
                        "constraint kind changed: mall.{key}: expected {}, found {}",
                        expected_def.kind, live_def.kind
                    ));
                }
                if expected_def.definition != live_def.definition {
                    issues.push(format!(
                        "constraint definition changed: mall.{key}: expected {}, found {}",
                        display_expr(&expected_def.definition),
                        display_expr(&live_def.definition)
                    ));
                }
            }
        }
    }
    for key in live.keys() {
        if !expected.contains_key(key) {
            issues.push(format!("unexpected constraint: mall.{key}"));
        }
    }
}

fn compare_policies(
    expected: &BTreeMap<String, PolicyDef>,
    live: &BTreeMap<String, PolicyDef>,
    issues: &mut Vec<String>,
) {
    for (key, expected_def) in expected {
        match live.get(key) {
            None => issues.push(format!("missing policy: mall.{key}")),
            Some(live_def) => {
                let mut diffs = Vec::new();
                if expected_def.permissive != live_def.permissive {
                    diffs.push(format!(
                        "permissive: expected {}, found {}",
                        expected_def.permissive, live_def.permissive
                    ));
                }
                if expected_def.command != live_def.command {
                    diffs.push(format!(
                        "cmd: expected {}, found {}",
                        expected_def.command, live_def.command
                    ));
                }
                if expected_def.roles != live_def.roles {
                    diffs.push(format!(
                        "roles: expected {}, found {}",
                        expected_def.roles, live_def.roles
                    ));
                }
                if expected_def.using_expr != live_def.using_expr {
                    diffs.push(format!(
                        "using: expected {}, found {}",
                        display_expr(&expected_def.using_expr),
                        display_expr(&live_def.using_expr)
                    ));
                }
                if expected_def.with_check_expr != live_def.with_check_expr {
                    diffs.push(format!(
                        "with_check: expected {}, found {}",
                        display_expr(&expected_def.with_check_expr),
                        display_expr(&live_def.with_check_expr)
                    ));
                }
                if !diffs.is_empty() {
                    issues.push(format!("policy changed: mall.{key} ({})", diffs.join("; ")));
                }
            }
        }
    }
    for (key, live_def) in live {
        if !expected.contains_key(key) {
            issues.push(format!(
                "unexpected policy: mall.{key} (permissive={}, cmd={}, roles={}, using={}, with_check={})",
                live_def.permissive,
                live_def.command,
                live_def.roles,
                display_expr(&live_def.using_expr),
                display_expr(&live_def.with_check_expr)
            ));
        }
    }
}

fn compare_indexes(
    expected: &BTreeMap<String, IndexDef>,
    live: &BTreeMap<String, IndexDef>,
    issues: &mut Vec<String>,
) {
    for (key, expected_def) in expected {
        match live.get(key) {
            None => issues.push(format!("missing index: mall.{key}")),
            Some(live_def) => {
                if expected_def.definition != live_def.definition {
                    issues.push(format!(
                        "index definition changed: mall.{key}: expected {}, found {}",
                        expected_def.definition, live_def.definition
                    ));
                }
                let flags = [
                    ("unique", expected_def.unique, live_def.unique),
                    ("primary", expected_def.primary, live_def.primary),
                    ("valid", expected_def.valid, live_def.valid),
                    ("ready", expected_def.ready, live_def.ready),
                ];
                for (flag, expected_value, live_value) in flags {
                    if expected_value != live_value {
                        issues.push(format!(
                            "index {key} flag {flag} changed: expected {expected_value}, found {live_value}"
                        ));
                    }
                }
            }
        }
    }
    for key in live.keys() {
        if !expected.contains_key(key) {
            issues.push(format!("unexpected index: mall.{key}"));
        }
    }
}

fn compare_triggers(
    expected: &BTreeMap<String, TriggerDef>,
    live: &BTreeMap<String, TriggerDef>,
    issues: &mut Vec<String>,
) {
    for (key, expected_def) in expected {
        match live.get(key) {
            None => issues.push(format!("missing trigger: mall.{key}")),
            Some(live_def) => {
                if expected_def.enabled != live_def.enabled {
                    issues.push(format!(
                        "trigger enabled changed: mall.{key}: expected {}, found {}",
                        expected_def.enabled, live_def.enabled
                    ));
                }
                if expected_def.definition != live_def.definition {
                    issues.push(format!(
                        "trigger definition changed: mall.{key}: expected {}, found {}",
                        expected_def.definition, live_def.definition
                    ));
                }
            }
        }
    }
    for key in live.keys() {
        if !expected.contains_key(key) {
            issues.push(format!("unexpected trigger: mall.{key}"));
        }
    }
}

fn compare_functions(
    expected: &BTreeMap<String, FunctionDef>,
    live: &BTreeMap<String, FunctionDef>,
    alias: Option<&str>,
    expected_baseline_owner: &str,
    issues: &mut Vec<String>,
) {
    for (key, expected_def) in expected {
        match live.get(key) {
            None => issues.push(format!("missing function: mall.{key}")),
            Some(live_def) => {
                if !owner_matches(
                    &expected_def.owner,
                    &live_def.owner,
                    alias,
                    expected_baseline_owner,
                ) {
                    issues.push(format!(
                        "function owner changed: mall.{key}: expected {}, found {}",
                        expected_def.owner, live_def.owner
                    ));
                }
                if expected_def.definition != live_def.definition {
                    issues.push(format!(
                        "function definition changed: mall.{key}: expected {}, found {}",
                        expected_def.definition, live_def.definition
                    ));
                }
            }
        }
    }
    for key in live.keys() {
        if !expected.contains_key(key) {
            issues.push(format!("unexpected function: mall.{key}"));
        }
    }
}

fn display_expr(value: &str) -> &str {
    if value.is_empty() {
        "-"
    } else {
        value
    }
}

fn display_grantee(grantee: &str, owner_label: &str) -> String {
    if grantee == OWNER_SENTINEL {
        owner_label.to_owned()
    } else {
        grantee.to_owned()
    }
}

fn describe_table_grant(grant: &TableGrant, owner_label: &str) -> String {
    let mut text = format!(
        "mall.{} {} to {}",
        grant.table,
        grant.privilege,
        display_grantee(&grant.grantee, owner_label)
    );
    if grant.grantable {
        text.push_str(" WITH GRANT OPTION");
    }
    text
}

fn describe_column_grant(grant: &ColumnGrant, owner_label: &str) -> String {
    let mut text = format!(
        "mall.{}.{} {} to {}",
        grant.table,
        grant.column,
        grant.privilege,
        display_grantee(&grant.grantee, owner_label)
    );
    if grant.grantable {
        text.push_str(" WITH GRANT OPTION");
    }
    text
}

fn describe_function_grant(grant: &FunctionGrant, owner_label: &str) -> String {
    let mut text = format!(
        "mall.{} {} to {}",
        grant.function,
        grant.privilege,
        display_grantee(&grant.grantee, owner_label)
    );
    if grant.grantable {
        text.push_str(" WITH GRANT OPTION");
    }
    text
}

fn describe_schema_grant(grant: &SchemaGrant, owner_label: &str) -> String {
    let mut text = format!(
        "schema {} {} to {}",
        grant.schema,
        grant.privilege,
        display_grantee(&grant.grantee, owner_label)
    );
    if grant.grantable {
        text.push_str(" WITH GRANT OPTION");
    }
    text
}

fn describe_default_acl(acl: &DefaultAcl) -> String {
    format!(
        "role={} namespace={} objtype={} entries={}",
        acl.role, acl.namespace, acl.object_type, acl.entries
    )
}

fn describe_role_membership(membership: &RoleMembership) -> String {
    format!(
        "{} -> {} (grantor {}, admin_option={}, inherit_option={}, set_option={})",
        membership.role,
        membership.member,
        membership.grantor,
        membership.admin_option,
        membership.inherit_option,
        membership.set_option
    )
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

/// SQL 词法规范化：仅折叠字面量外的空白为单个空格；字符串（单引号/E 字符串）、
/// 双引号标识符、dollar-quoted 字面量内部空白与内容原样保留。
pub fn normalize_sql(input: &str) -> String {
    let chars: Vec<char> = input.chars().collect();
    let len = chars.len();
    let mut out = String::with_capacity(input.len());
    let mut index = 0usize;
    let mut pending_space = false;

    while index < len {
        let ch = chars[index];
        if ch.is_whitespace() {
            while index < len && chars[index].is_whitespace() {
                index += 1;
            }
            if !out.is_empty() {
                pending_space = true;
            }
            continue;
        }
        if pending_space {
            out.push(' ');
            pending_space = false;
        }

        if ch == '-' && index + 1 < len && chars[index + 1] == '-' {
            out.push_str("--");
            index += 2;
            while index < len && chars[index] != '\n' {
                out.push(chars[index]);
                index += 1;
            }
            continue;
        }
        if ch == '/' && index + 1 < len && chars[index + 1] == '*' {
            out.push_str("/*");
            index += 2;
            while index < len {
                if chars[index] == '*' && index + 1 < len && chars[index + 1] == '/' {
                    out.push_str("*/");
                    index += 2;
                    break;
                }
                out.push(chars[index]);
                index += 1;
            }
            continue;
        }

        if ch == '$' {
            if let Some((tag, after_open)) = dollar_tag_at(&chars, index) {
                if let Some(closing) = find_dollar_closing(&chars, after_open, &tag) {
                    let end = closing + tag.chars().count();
                    out.extend(chars[index..end].iter());
                    index = end;
                    continue;
                }
            }
        }

        if ch == '\'' {
            let escape_string = matches!(out.chars().next_back(), Some('E' | 'e'))
                && out
                    .chars()
                    .rev()
                    .nth(1)
                    .is_none_or(|previous| !(previous.is_alphanumeric() || previous == '_'));
            out.push('\'');
            index += 1;
            while index < len {
                let current = chars[index];
                out.push(current);
                if escape_string && current == '\\' {
                    index += 1;
                    if index < len {
                        out.push(chars[index]);
                        index += 1;
                    }
                    continue;
                }
                if current == '\'' {
                    if index + 1 < len && chars[index + 1] == '\'' {
                        out.push('\'');
                        index += 2;
                        continue;
                    }
                    index += 1;
                    break;
                }
                index += 1;
            }
            continue;
        }

        if ch == '"' {
            out.push('"');
            index += 1;
            while index < len {
                let current = chars[index];
                out.push(current);
                if current == '"' {
                    if index + 1 < len && chars[index + 1] == '"' {
                        out.push('"');
                        index += 2;
                        continue;
                    }
                    index += 1;
                    break;
                }
                index += 1;
            }
            continue;
        }

        out.push(ch);
        index += 1;
    }
    out
}

fn dollar_tag_at(chars: &[char], start: usize) -> Option<(String, usize)> {
    let len = chars.len();
    let mut cursor = start + 1;
    if cursor >= len {
        return None;
    }
    if chars[cursor] == '$' {
        return Some(("$$".to_owned(), cursor + 1));
    }
    let first = chars[cursor];
    if !(first.is_ascii_alphabetic() || first == '_') {
        return None;
    }
    cursor += 1;
    while cursor < len && (chars[cursor].is_ascii_alphanumeric() || chars[cursor] == '_') {
        cursor += 1;
    }
    if cursor < len && chars[cursor] == '$' {
        let tag: String = chars[start..=cursor].iter().collect();
        Some((tag, cursor + 1))
    } else {
        None
    }
}

fn find_dollar_closing(chars: &[char], start: usize, tag: &str) -> Option<usize> {
    let tag_chars: Vec<char> = tag.chars().collect();
    let tag_len = tag_chars.len();
    if tag_len == 0 || chars.len() < tag_len {
        return None;
    }
    let mut index = start;
    while index + tag_len <= chars.len() {
        if chars[index..index + tag_len] == tag_chars[..] {
            return Some(index);
        }
        index += 1;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn live_from_expected(expected: &ExpectedCatalog) -> LiveCatalog {
        LiveCatalog {
            current_user: expected.schema_owner.clone(),
            bootstrap_superuser: Some(expected.schema_owner.clone()),
            tables: expected.tables.clone(),
            table_owners: expected.table_owners.clone(),
            schema_owner: expected.schema_owner.clone(),
            columns: expected.columns.clone(),
            constraints: expected.constraints.clone(),
            policies: expected.policies.clone(),
            indexes: expected.indexes.clone(),
            triggers: expected.triggers.clone(),
            functions: expected.functions.clone(),
            table_grants: expected.table_grants.clone(),
            column_grants: expected.column_grants.clone(),
            function_grants: expected.function_grants.clone(),
            schema_grants: expected.schema_grants.clone(),
            default_acls: expected.default_acls.clone(),
            role_memberships: expected.role_memberships.clone(),
            roles: expected.roles.clone(),
            rls_enabled: expected.rls_enabled,
            rls_forced: expected.rls_forced,
            rls_issues: Vec::new(),
        }
    }

    fn rewrite_owner_grants(live: &mut LiveCatalog, from: &str, to: &str) {
        let map_table = |grant: &TableGrant| TableGrant {
            grantee: if grant.grantee == from {
                to.to_owned()
            } else {
                grant.grantee.clone()
            },
            ..grant.clone()
        };
        let map_column = |grant: &ColumnGrant| ColumnGrant {
            grantee: if grant.grantee == from {
                to.to_owned()
            } else {
                grant.grantee.clone()
            },
            ..grant.clone()
        };
        let map_function = |grant: &FunctionGrant| FunctionGrant {
            grantee: if grant.grantee == from {
                to.to_owned()
            } else {
                grant.grantee.clone()
            },
            ..grant.clone()
        };
        let map_schema = |grant: &SchemaGrant| SchemaGrant {
            grantee: if grant.grantee == from {
                to.to_owned()
            } else {
                grant.grantee.clone()
            },
            ..grant.clone()
        };
        live.table_grants = live.table_grants.iter().map(map_table).collect();
        live.column_grants = live.column_grants.iter().map(map_column).collect();
        live.function_grants = live.function_grants.iter().map(map_function).collect();
        live.schema_grants = live.schema_grants.iter().map(map_schema).collect();
    }

    fn rewrite_uniform_owner(live: &mut LiveCatalog, from: &str, to: &str) {
        live.schema_owner = to.to_owned();
        for owner in live.table_owners.values_mut() {
            if *owner == from {
                *owner = to.to_owned();
            }
        }
        for function in live.functions.values_mut() {
            if function.owner == from {
                function.owner = to.to_owned();
            }
        }
        rewrite_owner_grants(live, from, to);
    }

    /// 把一组成员关系的 grantor 换成给定角色（模拟不同环境迁移执行者）。
    fn memberships_with_grantor(
        memberships: &BTreeSet<RoleMembership>,
        grantor: &str,
    ) -> BTreeSet<RoleMembership> {
        memberships
            .iter()
            .map(|membership| RoleMembership {
                grantor: grantor.to_owned(),
                ..membership.clone()
            })
            .collect()
    }

    /// 低权限 CREATEROLE 执行者为每个迁移创建的 `mall_*` 角色自动获得的成员关系。
    fn auto_memberships_for(
        expected: &ExpectedCatalog,
        executor: &str,
        grantor: &str,
        admin_option: bool,
    ) -> BTreeSet<RoleMembership> {
        expected
            .roles
            .keys()
            .filter(|name| name.starts_with("mall_"))
            .map(|role| RoleMembership {
                role: role.clone(),
                member: executor.to_owned(),
                grantor: grantor.to_owned(),
                admin_option,
                inherit_option: false,
                set_option: false,
            })
            .collect()
    }

    const MINIMAL_MANIFEST: &str = "tables\t1\n\
        table_owners\t1\n\
        schemas\t1\n\
        columns\t0\n\
        roles\t0\n\
        rls_enabled\t1\n\
        rls_forced\t1\n\
        constraints\t0\n\
        policies\t0\n\
        table_grants\t0\n\
        column_grants\t0\n\
        indexes\t0\n\
        triggers\t0\n\
        functions\t0\n\
        function_grants\t0\n\
        schema_grants\t0\n\
        default_acls\t0\n\
        role_memberships\t0\n\
        table\ta\n\
        table_owner\ta\ttrae\n\
        schema\tmall\ttrae\n";

    #[test]
    fn embedded_expected_catalog_matches_frozen_counts() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        assert_eq!(expected.tables_count, 70);
        assert_eq!(expected.table_owners_count, 70);
        assert_eq!(expected.schemas_count, 1);
        assert_eq!(expected.columns_count, 571);
        assert_eq!(expected.roles_count, 9);
        assert_eq!(expected.rls_enabled, 70);
        assert_eq!(expected.rls_forced, 70);
        assert_eq!(expected.constraints_count, 451);
        assert_eq!(expected.policies_count, 135);
        assert_eq!(expected.table_grants_count, 851);
        assert_eq!(expected.column_grants_count, 14);
        assert_eq!(expected.indexes_count, 201);
        assert_eq!(expected.triggers_count, 43);
        assert_eq!(expected.functions_count, 20);
        assert_eq!(expected.function_grants_count, 27);
        assert_eq!(expected.schema_grants_count, 9);
        assert_eq!(expected.default_acls_count, 0);
        assert_eq!(expected.role_memberships_count, 7);

        assert_eq!(expected.schema_owner, "trae");
        assert_eq!(
            expected.table_owners.get("audit").map(String::as_str),
            Some("trae")
        );
        let column = expected.columns.get("audit.action").expect("audit.action");
        assert_eq!(column.type_name, "text");
        assert!(column.not_null);
        let policy = expected
            .policies
            .get("cart_lines.own_lines")
            .expect("cart_lines.own_lines");
        assert_eq!(policy.command, "ALL");
        assert_eq!(policy.roles, "mall_buyer");
        assert!(expected.table_grants.contains(&TableGrant {
            table: "audit".to_owned(),
            grantee: "mall_command".to_owned(),
            privilege: "SELECT".to_owned(),
            grantable: false,
        }));
        // owner 显式 ACL 必须纳入基线
        assert!(expected.table_grants.contains(&TableGrant {
            table: "audit".to_owned(),
            grantee: "trae".to_owned(),
            privilege: "SELECT".to_owned(),
            grantable: false,
        }));
        assert!(expected.column_grants.contains(&ColumnGrant {
            table: "applications".to_owned(),
            column: "reason".to_owned(),
            grantee: "mall_admin".to_owned(),
            privilege: "UPDATE".to_owned(),
            grantable: false,
        }));
        assert!(expected.indexes.contains_key("audit.audit_time"));
        assert!(expected.triggers.contains_key("audit.immutable"));
        let actor = expected.functions.get("actor(scope text)").expect("actor");
        assert_eq!(actor.owner, "trae");
        assert!(actor.definition.contains("$function$"));
        assert!(expected.function_grants.contains(&FunctionGrant {
            function: "actor(scope text)".to_owned(),
            grantee: "mall_buyer".to_owned(),
            privilege: "EXECUTE".to_owned(),
            grantable: false,
        }));
        assert!(expected.schema_grants.contains(&SchemaGrant {
            schema: "mall".to_owned(),
            grantee: "mall_buyer".to_owned(),
            privilege: "USAGE".to_owned(),
            grantable: false,
        }));
        let buyer = expected.roles.get("mall_buyer").expect("mall_buyer");
        assert!(!buyer.can_login);
        assert!(buyer.inherit);
        assert_eq!(buyer.conn_limit, -1);
        assert_eq!(buyer.valid_until, "-");
        let baseline_owner = expected.roles.get("trae").expect("baseline owner role");
        assert!(baseline_owner.can_login);
        assert!(baseline_owner.superuser);
        assert!(baseline_owner.create_role);
        assert!(baseline_owner.create_db);
        assert!(baseline_owner.bypass_rls);
    }

    #[test]
    fn embedded_verify_sql_is_the_baseline_script() {
        assert!(VERIFY_SQL.contains("BEGIN;"));
        assert!(VERIFY_SQL.contains("ROLLBACK;"));
        assert!(VERIFY_SQL.contains("SET LOCAL ROLE mall_command;"));
        assert!(VERIFY_SQL.contains("Run only in an isolated, empty test database"));
    }

    #[test]
    fn normalize_sql_preserves_literal_whitespace_and_collapses_sql_whitespace() {
        assert_eq!(
            normalize_sql("  SELECT   a,\n\t b   FROM   mall.t  "),
            "SELECT a, b FROM mall.t"
        );
        // 纯 SQL 字面量内连续空白不得折叠（DBA 证明的规范化缺陷）
        let literal = "CHECK ((name)::text = 'a    b'::text)";
        assert_eq!(normalize_sql(literal), literal);
        assert!(normalize_sql("CHECK (((x)::text = 'a   b'::text))").contains("'a   b'"));
        // 双引号标识符内空白保留
        assert_eq!(
            normalize_sql("SELECT  \"col   name\"  FROM  t"),
            "SELECT \"col   name\" FROM t"
        );
        // E 字符串内空白与转义引号保留
        let escaped = normalize_sql("SELECT   E'it\\'s   ok'   AS  x");
        assert!(escaped.contains("E'it\\'s   ok'"), "escaped: {escaped}");
        // dollar-quoted 函数体内部换行与空白完整保留
        let function = "CREATE   FUNCTION  f()  RETURNS void  AS $body$\nBEGIN\n  PERFORM   1;\nEND $body$  LANGUAGE plpgsql";
        let normalized = normalize_sql(function);
        assert!(normalized.contains("$body$\nBEGIN\n  PERFORM   1;\nEND $body$"));
        assert!(normalized.starts_with("CREATE FUNCTION f() RETURNS void AS "));
    }

    #[test]
    fn manifest_escape_roundtrip_preserves_literals() {
        let raw = "line1\n\ttab\r\\slash 'x   y'";
        let encoded = encode_field(raw);
        assert!(!encoded.contains('\n'));
        assert!(!encoded.contains('\t'));
        assert_eq!(decode_field(&encoded, 1, "test").expect("decode"), raw);
        assert!(decode_field("bad\\q", 1, "test")
            .expect_err("invalid escape")
            .contains("invalid escape"));
        assert!(decode_field("dangling\\", 1, "test")
            .expect_err("dangling")
            .contains("dangling backslash"));
    }

    #[test]
    fn parse_accepts_minimal_manifest_and_rejects_bad_input() {
        assert!(parse_expected_catalog(MINIMAL_MANIFEST).is_ok());
        let broken = MINIMAL_MANIFEST.replace("tables\t1", "tables\t2");
        assert!(parse_expected_catalog(&broken)
            .expect_err("count mismatch")
            .contains("tables header"));
        assert!(parse_expected_catalog("tables\t1\nbogus\tx\n")
            .expect_err("unknown key")
            .contains("unknown key"));
        assert!(parse_expected_catalog("tables\tnope\n")
            .expect_err("bad number")
            .contains("non-negative integer"));
        assert!(parse_expected_catalog("")
            .expect_err("missing header")
            .contains("missing 'tables'"));
        let bad_bool = MINIMAL_MANIFEST.replace(
            "schema\tmall\ttrae\n",
            "schema\tmall\ttrae\nrole\tr\tmaybe\tfalse\tfalse\tfalse\tfalse\tfalse\ttrue\t-1\t-\n",
        );
        assert!(parse_expected_catalog(&bad_bool)
            .expect_err("bad bool")
            .contains("must be true/false"));
        let bad_conn_limit = MINIMAL_MANIFEST.replace(
            "schema\tmall\ttrae\n",
            "schema\tmall\ttrae\nrole\tr\tfalse\tfalse\tfalse\tfalse\tfalse\tfalse\ttrue\tnope\t-\n",
        );
        assert!(parse_expected_catalog(&bad_conn_limit)
            .expect_err("bad conn_limit")
            .contains("role conn_limit expects an integer"));
        let bad_role_fields = format!(
            "{MINIMAL_MANIFEST}role\tr\tfalse\tfalse\tfalse\tfalse\tfalse\tfalse\ttrue\t-1\n"
        );
        assert!(parse_expected_catalog(&bad_role_fields)
            .expect_err("bad role field count")
            .contains("expects 11 fields"));
        let bad_membership_fields =
            format!("{MINIMAL_MANIFEST}role_membership\tmall_admin\tmall_buyer\ttrae\tfalse\n");
        assert!(parse_expected_catalog(&bad_membership_fields)
            .expect_err("bad membership field count")
            .contains("expects 7 fields"));
        let nul_field = MINIMAL_MANIFEST.replace("table\ta\n", "table\ta\u{0}b\n");
        assert!(parse_expected_catalog(&nul_field)
            .expect_err("NUL field")
            .contains("NUL byte"));
        let bad_fields = format!("{MINIMAL_MANIFEST}policy\ta.b\n");
        assert!(parse_expected_catalog(&bad_fields)
            .expect_err("bad field count")
            .contains("expects 7 fields"));
        let bad_escape =
            MINIMAL_MANIFEST.replace("table\ta\n", "table\ta\nfunction\tf()\ttrae\tbad\\q\n");
        assert!(parse_expected_catalog(&bad_escape)
            .expect_err("bad escape")
            .contains("invalid escape"));
        let duplicate = MINIMAL_MANIFEST.replace("table\ta\n", "table\ta\ntable\ta\n");
        assert!(parse_expected_catalog(&duplicate)
            .expect_err("duplicate table")
            .contains("duplicate table"));
        let missing_owner = MINIMAL_MANIFEST
            .replace("table_owners\t1", "table_owners\t0")
            .replace("table_owner\ta\ttrae\n", "");
        assert!(parse_expected_catalog(&missing_owner)
            .expect_err("missing owner")
            .contains("missing table_owner"));
    }

    #[test]
    fn identical_catalog_yields_no_issues() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let live = live_from_expected(&expected);
        assert!(compare_catalogs(&expected, &live).is_empty());
    }

    #[test]
    fn app_role_memberships_are_strict_except_env_grantor() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        assert_eq!(expected.role_memberships_count, 7);
        let roles: BTreeSet<&str> = expected
            .role_memberships
            .iter()
            .map(|membership| membership.role.as_str())
            .collect();
        assert_eq!(
            roles,
            BTreeSet::from([
                "mall_admin",
                "mall_buyer",
                "mall_callback",
                "mall_command",
                "mall_finance",
                "mall_jobs",
                "mall_supplier",
            ])
        );
        for membership in &expected.role_memberships {
            assert_eq!(membership.member, "mall_app");
            assert_eq!(membership.grantor, expected.schema_owner);
            assert!(!membership.admin_option);
            assert!(!membership.inherit_option);
            assert!(membership.set_option);
        }
        let app = expected.roles.get("mall_app").expect("mall_app role");
        assert!(app.can_login);
        assert!(!app.superuser);
        assert!(!app.bypass_rls);
        assert!(!app.create_role);
        assert!(!app.create_db);
        assert!(!app.replication);
        assert_eq!(app.conn_limit, -1);
        assert_eq!(app.valid_until, "-");

        let original = expected
            .role_memberships
            .iter()
            .next()
            .expect("membership")
            .clone();

        // grantor 为合法环境角色（verify 连接角色）：允许。
        let mut live = live_from_expected(&expected);
        live.current_user = "verifier".to_owned();
        live.role_memberships = memberships_with_grantor(&expected.role_memberships, "verifier");
        assert!(
            compare_catalogs(&expected, &live).is_empty(),
            "env grantor must pass"
        );

        // grantor 为非环境角色：必须报错。
        let mut live = live_from_expected(&expected);
        live.role_memberships = memberships_with_grantor(&expected.role_memberships, "zz_grantor");
        let issues = compare_catalogs(&expected, &live);
        assert!(
            issues.iter().any(|issue| issue.starts_with(&format!(
                "missing role membership: {} -> mall_app",
                original.role
            ))),
            "issues: {issues:?}"
        );

        // 缺一条：计数 + missing。
        let mut live = live_from_expected(&expected);
        assert!(live.role_memberships.remove(&original));
        let issues = compare_catalogs(&expected, &live);
        assert!(
            issues
                .iter()
                .any(|issue| issue == "role membership count: expected 7, found 6"),
            "issues: {issues:?}"
        );
        assert!(issues.iter().any(|issue| issue.starts_with(&format!(
            "missing role membership: {} -> mall_app",
            original.role
        ))));

        // 多一条（业务角色之间）：计数 + unexpected。
        let mut live = live_from_expected(&expected);
        live.role_memberships.insert(RoleMembership {
            role: "mall_admin".to_owned(),
            member: "mall_buyer".to_owned(),
            grantor: expected.schema_owner.clone(),
            admin_option: false,
            inherit_option: true,
            set_option: true,
        });
        let issues = compare_catalogs(&expected, &live);
        assert!(
            issues
                .iter()
                .any(|issue| issue == "role membership count: expected 7, found 8"),
            "issues: {issues:?}"
        );
        assert!(
            issues
                .iter()
                .any(|issue| issue
                    .starts_with("unexpected role membership: mall_admin -> mall_buyer"))
        );

        // 选项被改（inherit_option=true）：missing + unexpected，计数不变。
        let mut live = live_from_expected(&expected);
        assert!(live.role_memberships.remove(&original));
        live.role_memberships.insert(RoleMembership {
            inherit_option: true,
            ..original.clone()
        });
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.iter().any(|issue| issue.starts_with(&format!(
            "missing role membership: {} -> mall_app",
            original.role
        ))));
        assert!(issues.iter().any(|issue| {
            issue.starts_with(&format!(
                "unexpected role membership: {} -> mall_app",
                original.role
            )) && issue.contains("inherit_option=true")
        }));

        // 同一 (role, member) 的重复行（另一个环境 grantor）不得被 grantor 归一吞掉。
        let mut live = live_from_expected(&expected);
        live.current_user = "verifier".to_owned();
        live.role_memberships.insert(RoleMembership {
            grantor: "verifier".to_owned(),
            ..original.clone()
        });
        let issues = compare_catalogs(&expected, &live);
        assert!(
            issues
                .iter()
                .any(|issue| issue == "role membership count: expected 7, found 8"),
            "issues: {issues:?}"
        );
        assert!(issues.iter().any(|issue| issue.starts_with(&format!(
            "unexpected role membership: {} -> mall_app",
            original.role
        ))));
    }

    #[test]
    fn migration_executor_alias_accepts_current_user_as_baseline_owner() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        let baseline_owner = expected.schema_owner.clone();
        live.current_user = "ci_runner".to_owned();
        live.schema_owner = "ci_runner".to_owned();
        for owner in live.table_owners.values_mut() {
            if *owner == baseline_owner {
                *owner = "ci_runner".to_owned();
            }
        }
        live.table_grants = live
            .table_grants
            .iter()
            .map(|grant| TableGrant {
                grantee: if grant.grantee == baseline_owner {
                    "ci_runner".to_owned()
                } else {
                    grant.grantee.clone()
                },
                ..grant.clone()
            })
            .collect();
        live.column_grants = live
            .column_grants
            .iter()
            .map(|grant| ColumnGrant {
                grantee: if grant.grantee == baseline_owner {
                    "ci_runner".to_owned()
                } else {
                    grant.grantee.clone()
                },
                ..grant.clone()
            })
            .collect();
        live.function_grants = live
            .function_grants
            .iter()
            .map(|grant| FunctionGrant {
                grantee: if grant.grantee == baseline_owner {
                    "ci_runner".to_owned()
                } else {
                    grant.grantee.clone()
                },
                ..grant.clone()
            })
            .collect();
        live.schema_grants = live
            .schema_grants
            .iter()
            .map(|grant| SchemaGrant {
                grantee: if grant.grantee == baseline_owner {
                    "ci_runner".to_owned()
                } else {
                    grant.grantee.clone()
                },
                ..grant.clone()
            })
            .collect();
        for function in live.functions.values_mut() {
            if function.owner == baseline_owner {
                function.owner = "ci_runner".to_owned();
            }
        }
        let mut executor_role = live
            .roles
            .get(&baseline_owner)
            .expect("baseline owner role")
            .clone();
        executor_role.name = "ci_runner".to_owned();
        live.roles.insert("ci_runner".to_owned(), executor_role);
        // 迁移执行者即 ci_runner：0002 建立的成员关系 grantor 随之变化，只允许这一种差异。
        live.role_memberships = memberships_with_grantor(&expected.role_memberships, "ci_runner");
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.is_empty(), "issues: {issues:?}");
    }

    #[test]
    fn single_object_owner_to_verify_user_is_not_masked() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let baseline_owner = expected.schema_owner.clone();
        let verifier = "verifier";
        let mut live = live_from_expected(&expected);
        let mut verifier_role = live.roles.get(&baseline_owner).expect("owner role").clone();
        verifier_role.name = verifier.to_owned();
        live.roles.insert(verifier.to_owned(), verifier_role);
        live.current_user = verifier.to_owned();

        // 单表属主改为 verify 连接用户：live 属主不再一致，别名必须禁用并逐字面报错。
        live.table_owners
            .insert("audit".to_owned(), verifier.to_owned());
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.iter().any(|issue| {
            issue == "table owner changed: mall.audit: expected trae, found verifier"
        }));

        // 单函数属主改为 verify 连接用户。
        let mut live = live_from_expected(&expected);
        live.current_user = verifier.to_owned();
        let mut verifier_role = live.roles.get(&baseline_owner).expect("owner role").clone();
        verifier_role.name = verifier.to_owned();
        live.roles.insert(verifier.to_owned(), verifier_role);
        live.functions
            .get_mut("actor(scope text)")
            .expect("actor")
            .owner = verifier.to_owned();
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.iter().any(|issue| {
            issue == "function owner changed: mall.actor(scope text): expected trae, found verifier"
        }));

        // schema 属主改为 verify 连接用户。
        let mut live = live_from_expected(&expected);
        live.current_user = verifier.to_owned();
        let mut verifier_role = live.roles.get(&baseline_owner).expect("owner role").clone();
        verifier_role.name = verifier.to_owned();
        live.roles.insert(verifier.to_owned(), verifier_role);
        live.schema_owner = verifier.to_owned();
        let issues = compare_catalogs(&expected, &live);
        assert!(issues
            .iter()
            .any(|issue| { issue == "schema owner changed: mall: expected trae, found verifier" }));
    }

    #[test]
    fn count_neutral_revoke_owner_grant_and_grant_to_verifier_is_reported() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        let baseline_owner = expected.schema_owner.clone();
        let verifier = "verifier";
        let mut verifier_role = live.roles.get(&baseline_owner).expect("owner role").clone();
        verifier_role.name = verifier.to_owned();
        live.roles.insert(verifier.to_owned(), verifier_role);
        live.current_user = verifier.to_owned();

        let owner_grant = TableGrant {
            table: "audit".to_owned(),
            grantee: baseline_owner.clone(),
            privilege: "SELECT".to_owned(),
            grantable: false,
        };
        assert!(live.table_grants.remove(&owner_grant));
        live.table_grants.insert(TableGrant {
            grantee: verifier.to_owned(),
            ..owner_grant
        });
        assert_eq!(live.table_grants.len(), expected.table_grants_count);
        let issues = compare_catalogs(&expected, &live);
        assert!(
            issues
                .iter()
                .any(|issue| issue == "missing table grant: mall.audit SELECT to trae"),
            "issues: {issues:?}"
        );
        assert!(
            issues
                .iter()
                .any(|issue| issue == "unexpected table grant: mall.audit SELECT to verifier"),
            "issues: {issues:?}"
        );
    }

    #[test]
    fn uniform_lowpriv_executor_alias_accepts_only_exact_auto_memberships() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        let baseline_owner = expected.schema_owner.clone();
        let executor = "lowpriv";
        let executor_role = RoleDef {
            name: executor.to_owned(),
            can_login: true,
            superuser: false,
            bypass_rls: false,
            create_role: true,
            create_db: false,
            replication: false,
            inherit: true,
            conn_limit: -1,
            valid_until: "-".to_owned(),
        };
        live.roles
            .insert(executor.to_owned(), executor_role.clone());
        live.current_user = baseline_owner.clone();
        live.bootstrap_superuser = Some(baseline_owner.clone());
        rewrite_uniform_owner(&mut live, &baseline_owner, executor);
        let auto_memberships = auto_memberships_for(&expected, executor, &baseline_owner, true);
        let app_memberships = memberships_with_grantor(&expected.role_memberships, executor);
        live.role_memberships = auto_memberships.union(&app_memberships).cloned().collect();
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.is_empty(), "issues: {issues:?}");

        // 任意额外成员关系都必须严格报错（即使自动 7 条完整存在）。
        live.role_memberships.insert(RoleMembership {
            role: "mall_admin".to_owned(),
            member: "mall_buyer".to_owned(),
            grantor: baseline_owner.clone(),
            admin_option: false,
            inherit_option: true,
            set_option: true,
        });
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.iter().any(|issue| {
            issue.contains("unexpected role membership: mall_admin -> mall_buyer")
        }));

        // 自动成员关系缺一条或选项被改：不满足“恰好 7 条完整自动形态”，全部报 unexpected。
        let mut tampered = live_from_expected(&expected);
        tampered.roles.insert(executor.to_owned(), executor_role);
        tampered.current_user = baseline_owner.clone();
        tampered.bootstrap_superuser = Some(baseline_owner.clone());
        rewrite_uniform_owner(&mut tampered, &baseline_owner, executor);
        let mut incomplete = auto_memberships.clone();
        let removed = incomplete.iter().next().cloned().expect("auto row");
        incomplete.remove(&removed);
        tampered.role_memberships = incomplete.union(&app_memberships).cloned().collect();
        let issues = compare_catalogs(&expected, &tampered);
        assert!(issues
            .iter()
            .any(|issue| { issue.contains("unexpected role membership: mall_") }));
        assert!(
            !compare_catalogs(&expected, &tampered).is_empty(),
            "incomplete auto memberships must not pass"
        );
    }

    #[test]
    fn uniform_owner_alias_does_not_mask_grant_to_verifier_named_like_baseline_owner() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let baseline_owner = expected.schema_owner.clone();
        let executor = "lowpriv";
        let mut live = live_from_expected(&expected);
        live.roles.insert(
            executor.to_owned(),
            RoleDef {
                name: executor.to_owned(),
                can_login: true,
                superuser: false,
                bypass_rls: false,
                create_role: true,
                create_db: false,
                replication: false,
                inherit: true,
                conn_limit: -1,
                valid_until: "-".to_owned(),
            },
        );
        live.current_user = baseline_owner.clone();
        live.bootstrap_superuser = Some(baseline_owner.clone());
        rewrite_uniform_owner(&mut live, &baseline_owner, executor);
        live.role_memberships = auto_memberships_for(&expected, executor, &baseline_owner, true)
            .union(&memberships_with_grantor(
                &expected.role_memberships,
                executor,
            ))
            .cloned()
            .collect();

        // 将 owner 的 SELECT 授权换给与基线属主同名的真实角色 trae（verify 连接角色）：
        // 不能因名字与基线属主相同而被映射成 owner 哨兵掩盖。
        let owner_grant = TableGrant {
            table: "audit".to_owned(),
            grantee: executor.to_owned(),
            privilege: "SELECT".to_owned(),
            grantable: false,
        };
        assert!(live.table_grants.remove(&owner_grant));
        live.table_grants.insert(TableGrant {
            grantee: baseline_owner.clone(),
            ..owner_grant
        });
        let issues = compare_catalogs(&expected, &live);
        assert!(
            issues
                .iter()
                .any(|issue| issue == "missing table grant: mall.audit SELECT to trae"),
            "issues: {issues:?}"
        );
        assert!(
            issues
                .iter()
                .any(|issue| issue == "unexpected table grant: mall.audit SELECT to trae"),
            "issues: {issues:?}"
        );
    }

    #[test]
    fn lowpriv_executor_accepts_dba_described_auto_membership_shape() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let baseline_owner = expected.schema_owner.clone();
        let executor = "lowpriv";
        let mut live = live_from_expected(&expected);
        live.roles.insert(
            executor.to_owned(),
            RoleDef {
                name: executor.to_owned(),
                can_login: true,
                superuser: false,
                bypass_rls: false,
                create_role: true,
                create_db: false,
                replication: false,
                inherit: true,
                conn_limit: -1,
                valid_until: "-".to_owned(),
            },
        );
        live.current_user = baseline_owner.clone();
        live.bootstrap_superuser = Some(baseline_owner.clone());
        rewrite_uniform_owner(&mut live, &baseline_owner, executor);
        live.role_memberships = auto_memberships_for(&expected, executor, executor, false)
            .union(&memberships_with_grantor(
                &expected.role_memberships,
                executor,
            ))
            .cloned()
            .collect();
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.is_empty(), "issues: {issues:?}");
    }

    #[test]
    fn role_and_membership_scope_covers_all_non_system_roles() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        live.roles.insert(
            "zz_shadow".to_owned(),
            RoleDef {
                name: "zz_shadow".to_owned(),
                can_login: true,
                superuser: true,
                bypass_rls: false,
                create_role: false,
                create_db: false,
                replication: false,
                inherit: true,
                conn_limit: -1,
                valid_until: "-".to_owned(),
            },
        );
        let issues = compare_catalogs(&expected, &live);
        assert!(issues
            .iter()
            .any(|issue| issue == "unexpected role: zz_shadow"));

        for role in ["pg_read_all_data", "pg_monitor"] {
            let mut live = live_from_expected(&expected);
            live.role_memberships.insert(RoleMembership {
                role: role.to_owned(),
                member: "mall_buyer".to_owned(),
                grantor: "trae".to_owned(),
                admin_option: false,
                inherit_option: true,
                set_option: true,
            });
            let issues = compare_catalogs(&expected, &live);
            assert!(issues.iter().any(|issue| {
                issue.starts_with(&format!("unexpected role membership: {role} -> mall_buyer"))
            }));
        }

        let mut live = live_from_expected(&expected);
        live.roles
            .get_mut("mall_buyer")
            .expect("mall_buyer")
            .conn_limit = 5;
        live.roles
            .get_mut("mall_buyer")
            .expect("mall_buyer")
            .valid_until = "2030-01-01T00:00:00.000000Z".to_owned();
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.iter().any(|issue| {
            issue.contains("role mall_buyer attributes changed:")
                && issue.contains("connlimit: expected -1, found 5")
                && issue.contains("valid_until: expected -, found 2030-01-01T00:00:00.000000Z")
        }));
    }

    #[test]
    fn verify_user_differs_from_owner_and_bootstrap_alias_are_accepted() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let baseline_owner = expected.schema_owner.clone();
        let mut live = live_from_expected(&expected);
        let mut verifier_role = live.roles.get(&baseline_owner).expect("owner role").clone();
        verifier_role.name = "verifier".to_owned();
        live.roles.insert("verifier".to_owned(), verifier_role);
        live.current_user = "verifier".to_owned();
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.is_empty(), "issues: {issues:?}");

        // 模拟 CI 以当前 OS 用户 runner 建集群与迁移（基线属主 trae 不存在 live 角色）。
        let mut live = live_from_expected(&expected);
        live.current_user = "runner".to_owned();
        live.bootstrap_superuser = Some("runner".to_owned());
        live.roles.remove(&baseline_owner);
        let runner_role = RoleDef {
            name: "runner".to_owned(),
            can_login: true,
            superuser: true,
            bypass_rls: true,
            create_role: true,
            create_db: true,
            replication: true,
            inherit: true,
            conn_limit: -1,
            valid_until: "-".to_owned(),
        };
        live.roles.insert("runner".to_owned(), runner_role);
        rewrite_uniform_owner(&mut live, &baseline_owner, "runner");
        live.role_memberships = memberships_with_grantor(&expected.role_memberships, "runner");
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.is_empty(), "issues: {issues:?}");
    }

    #[test]
    fn uniform_app_role_owner_cannot_use_alias() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        live.schema_owner = "mall_jobs".to_owned();
        for owner in live.table_owners.values_mut() {
            *owner = "mall_jobs".to_owned();
        }
        for function in live.functions.values_mut() {
            function.owner = "mall_jobs".to_owned();
        }
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.iter().any(|issue| {
            issue == "table owner changed: mall.audit: expected trae, found mall_jobs"
        }));
        assert!(issues.iter().any(|issue| {
            issue == "schema owner changed: mall: expected trae, found mall_jobs"
        }));
    }

    #[test]
    fn owner_and_owner_acl_changes_are_reported() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        live.table_owners
            .insert("audit".to_owned(), "mall_jobs".to_owned());
        let owner_grant = TableGrant {
            table: "audit".to_owned(),
            grantee: "trae".to_owned(),
            privilege: "SELECT".to_owned(),
            grantable: false,
        };
        assert!(live.table_grants.remove(&owner_grant));
        live.table_grants.insert(TableGrant {
            grantee: "trae".to_owned(),
            grantable: true,
            ..owner_grant.clone()
        });
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.iter().any(|issue| {
            issue == "table owner changed: mall.audit: expected trae, found mall_jobs"
        }));
        assert!(issues
            .iter()
            .any(|issue| { issue == "missing table grant: mall.audit SELECT to trae" }));
        assert!(issues.iter().any(|issue| {
            issue == "unexpected table grant: mall.audit SELECT to trae WITH GRANT OPTION"
        }));
    }

    #[test]
    fn renamed_column_is_reported_as_missing_and_unexpected() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        let target = "applications.business_profile".to_owned();
        let definition = live.columns.remove(&target).expect("column present");
        live.columns.insert(
            "applications.business_profile_broken".to_owned(),
            definition,
        );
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
    fn policy_condition_rewrite_and_policy_delete_are_reported() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        let policy = live
            .policies
            .get_mut("cart_lines.own_lines")
            .expect("policy present");
        policy.command = "ALL".to_owned();
        policy.roles = "PUBLIC".to_owned();
        policy.using_expr = "true".to_owned();
        policy.with_check_expr = "true".to_owned();
        live.policies.remove("merchants.mall_admin");
        let issues = compare_catalogs(&expected, &live);
        assert!(issues
            .iter()
            .any(|issue| issue.contains("policy changed: mall.cart_lines.own_lines")));
        assert!(issues
            .iter()
            .any(|issue| issue.contains("roles: expected mall_buyer, found PUBLIC")));
        assert!(issues.iter().any(|issue| issue.contains("using: expected")));
        assert!(issues
            .iter()
            .any(|issue| issue == "missing policy: mall.merchants.mall_admin"));
    }

    #[test]
    fn revoked_table_column_and_owner_grants_are_reported() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        let table_grant = TableGrant {
            table: "audit".to_owned(),
            grantee: "mall_command".to_owned(),
            privilege: "SELECT".to_owned(),
            grantable: false,
        };
        assert!(live.table_grants.remove(&table_grant));
        let owner_grant = TableGrant {
            table: "audit".to_owned(),
            grantee: "trae".to_owned(),
            privilege: "UPDATE".to_owned(),
            grantable: false,
        };
        assert!(live.table_grants.remove(&owner_grant));
        let column_grant = ColumnGrant {
            table: "applications".to_owned(),
            column: "reason".to_owned(),
            grantee: "mall_admin".to_owned(),
            privilege: "UPDATE".to_owned(),
            grantable: false,
        };
        assert!(live.column_grants.remove(&column_grant));
        let issues = compare_catalogs(&expected, &live);
        assert!(issues
            .iter()
            .any(|issue| issue.contains("missing table grant: mall.audit SELECT to mall_command")));
        assert!(issues
            .iter()
            .any(|issue| issue.contains("missing table grant: mall.audit UPDATE to trae")));
        assert!(issues.iter().any(|issue| {
            issue.contains("missing column grant: mall.applications.reason UPDATE to mall_admin")
        }));
    }

    #[test]
    fn narrowed_column_type_and_dropped_constraint_are_reported() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        live.columns
            .get_mut("audit.action")
            .expect("audit.action")
            .type_name = "character varying(4)".to_owned();
        live.constraints
            .remove("attempts.attempts_attempt_no_check")
            .expect("constraint present");
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.iter().any(|issue| {
            issue
                == "column type changed: mall.audit.action: expected text, found character varying(4)"
        }));
        assert!(issues.iter().any(|issue| {
            issue == "missing constraint: mall.attempts.attempts_attempt_no_check"
        }));
    }

    #[test]
    fn index_trigger_and_function_differences_are_reported() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        live.indexes.remove("audit.audit_time").expect("index");
        live.triggers
            .get_mut("audit.immutable")
            .expect("trigger")
            .definition = "CREATE TRIGGER changed".to_owned();
        let function = live
            .functions
            .remove("validate_journal()")
            .expect("function");
        live.functions
            .insert("validate_journal_renamed()".to_owned(), function);
        live.function_grants
            .retain(|grant| grant.function != "actor(scope text)");
        live.schema_grants.remove(&SchemaGrant {
            schema: "mall".to_owned(),
            grantee: "mall_buyer".to_owned(),
            privilege: "USAGE".to_owned(),
            grantable: false,
        });
        let issues = compare_catalogs(&expected, &live);
        assert!(issues
            .iter()
            .any(|issue| issue == "missing index: mall.audit.audit_time"));
        assert!(issues
            .iter()
            .any(|issue| issue.contains("trigger definition changed: mall.audit.immutable")));
        assert!(issues
            .iter()
            .any(|issue| issue == "missing function: mall.validate_journal()"));
        assert!(issues
            .iter()
            .any(|issue| issue == "unexpected function: mall.validate_journal_renamed()"));
        assert!(issues
            .iter()
            .any(|issue| issue.contains("missing function grant: mall.actor(scope text)")));
        assert!(issues
            .iter()
            .any(|issue| issue.contains("missing schema grant: schema mall USAGE to mall_buyer")));
    }

    #[test]
    fn role_membership_default_acl_and_role_attributes_are_reported() {
        let expected = parse_expected_catalog(EXPECTED_CATALOG).expect("catalog fixture");
        let mut live = live_from_expected(&expected);
        live.role_memberships.insert(RoleMembership {
            role: "mall_admin".to_owned(),
            member: "mall_buyer".to_owned(),
            grantor: "trae".to_owned(),
            admin_option: false,
            inherit_option: true,
            set_option: true,
        });
        live.default_acls.insert(DefaultAcl {
            role: "trae".to_owned(),
            namespace: "mall".to_owned(),
            object_type: "r".to_owned(),
            entries: "mall_buyer:SELECT:false".to_owned(),
        });
        live.roles
            .get_mut("mall_buyer")
            .expect("mall_buyer")
            .inherit = false;
        let issues = compare_catalogs(&expected, &live);
        assert!(issues.iter().any(|issue| {
            issue
                == "unexpected role membership: mall_admin -> mall_buyer \
                    (grantor trae, admin_option=false, inherit_option=true, set_option=true)"
        }));
        assert!(issues.iter().any(|issue| {
            issue
                == "unexpected default ACL: role=trae namespace=mall objtype=r entries=mall_buyer:SELECT:false"
        }));
        assert!(issues.iter().any(|issue| {
            issue == "role mall_buyer attributes changed: inherit: expected true, found false"
        }));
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
        live.roles.remove("mall_jobs");
        live.roles
            .get_mut("mall_buyer")
            .expect("mall_buyer")
            .can_login = true;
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
        assert!(issues.iter().any(|issue| {
            issue.contains("role mall_buyer attributes changed: login: expected false, found true")
        }));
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
        assert_eq!(VerifyError::PgOptionsRejected.exit_code(), 2);
        assert_eq!(
            VerifyError::SessionIdentity {
                session_user: "trae".to_owned(),
                current_user: "lowpriv".to_owned(),
                role: "lowpriv".to_owned(),
                authenticated_user: Some("trae".to_owned()),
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
        assert_eq!(
            VerifyError::CatalogFixture {
                reason: "broken manifest".to_owned()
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

    #[test]
    fn pgoptions_rejection_exits_non_zero_and_names_the_replacement() {
        let error = VerifyError::PgOptionsRejected;
        assert_eq!(error.exit_code(), 2);
        let text = error.to_string();
        assert!(text.contains("PGOPTIONS"), "text: {text}");
        assert!(text.contains("MALL_*_CONNECT_TIMEOUT_SECS"), "text: {text}");
        assert!(text.contains("迁移与校验不接受 PGOPTIONS"), "text: {text}");
        assert!(
            text.contains("B2B-Verify.sql is not executed"),
            "text: {text}"
        );
    }

    fn encode_field(value: &str) -> String {
        let mut encoded = String::with_capacity(value.len());
        for ch in value.chars() {
            match ch {
                '\\' => encoded.push_str("\\\\"),
                '\n' => encoded.push_str("\\n"),
                '\r' => encoded.push_str("\\r"),
                '\t' => encoded.push_str("\\t"),
                _ => encoded.push(ch),
            }
        }
        encoded
    }
}
