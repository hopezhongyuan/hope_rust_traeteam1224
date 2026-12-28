//! I0-02 迁移器集成测试：每项用例自建独立临时 PostgreSQL 集群（私有数据目录 700、
//! 私有 Unix socket、关闭 TCP、当前 OS 用户为超级用户），退出时停库并删除目录。
//! 缺库（找不到 initdb/pg_ctl/psql）直接判失败，不跳过。

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

const PORT: u16 = 55440;
const DB: &str = "mall_test";
const TEST_DB: &str = "postgres";

static COUNTER: AtomicUsize = AtomicUsize::new(0);

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(Path::parent)
        .expect("workspace root")
        .to_path_buf()
}

fn current_user() -> String {
    let out = Command::new("id").arg("-un").output().expect("run id -un");
    assert!(out.status.success(), "id -un failed");
    String::from_utf8_lossy(&out.stdout).trim().to_owned()
}

fn tool(name: &str, args: &[&str]) -> std::process::Output {
    Command::new(name)
        .args(args)
        .output()
        .unwrap_or_else(|err| panic!("{name} 不可用（缺库判失败）: {err}"))
}

struct Cluster {
    dir: PathBuf,
    user: String,
}

impl Cluster {
    fn start(label: &str) -> Self {
        let unique = format!(
            "hope-i0-02-{label}-{}-{}",
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::SeqCst)
        );
        let dir = std::env::temp_dir().join(unique);
        fs::create_dir(&dir).expect("create cluster dir");
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).expect("chmod 700");
        let user = current_user();
        let data = dir.join("db");
        let data_str = data.to_str().expect("utf-8 path");

        let init = tool(
            "initdb",
            &[
                "-D",
                data_str,
                "--auth-local=trust",
                "--auth-host=reject",
                "--locale=C",
                "-E",
                "UTF8",
                "-U",
                &user,
            ],
        );
        assert!(
            init.status.success(),
            "initdb failed: {}",
            String::from_utf8_lossy(&init.stderr)
        );

        let options = format!(
            "-k {} -h '' -p {PORT} -c shared_buffers=16MB -c max_connections=12",
            dir.display()
        );
        let log = dir.join("postgres.log");
        let start = tool(
            "pg_ctl",
            &[
                "-D",
                data_str,
                "-l",
                log.to_str().expect("utf-8 path"),
                "-o",
                &options,
                "-w",
                "start",
            ],
        );
        assert!(
            start.status.success(),
            "pg_ctl start failed: {}",
            String::from_utf8_lossy(&start.stderr)
        );

        let cluster = Self { dir, user };
        cluster.psql(TEST_DB, &format!("CREATE DATABASE {DB}"));
        cluster
    }

    fn psql(&self, db: &str, sql: &str) -> String {
        let out = tool(
            "psql",
            &[
                "-X",
                "-q",
                "-A",
                "-t",
                "-v",
                "ON_ERROR_STOP=1",
                "-h",
                self.dir.to_str().expect("utf-8 path"),
                "-p",
                &PORT.to_string(),
                "-U",
                &self.user,
                "-d",
                db,
                "-c",
                sql,
            ],
        );
        assert!(
            out.status.success(),
            "psql failed: {}\nSQL: {sql}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim().to_owned()
    }

    fn scalar(&self, sql: &str) -> String {
        self.psql(DB, sql)
    }

    /// 以 psql 直接重放迁移文件（用于验证脚本自身的幂等性，不经过迁移器版本表）。
    fn psql_file(&self, path: &Path) -> std::process::Output {
        tool(
            "psql",
            &[
                "-X",
                "-q",
                "-v",
                "ON_ERROR_STOP=1",
                "-h",
                self.dir.to_str().expect("utf-8 path"),
                "-p",
                &PORT.to_string(),
                "-U",
                &self.user,
                "-d",
                DB,
                "-f",
                path.to_str().expect("utf-8 path"),
            ],
        )
    }

    fn schema_dump(&self) -> String {
        let out = tool(
            "pg_dump",
            &[
                "-h",
                self.dir.to_str().expect("utf-8 path"),
                "-p",
                &PORT.to_string(),
                "-U",
                &self.user,
                "-d",
                DB,
                "--schema-only",
            ],
        );
        assert!(
            out.status.success(),
            "pg_dump failed: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        // pg_dump 17.12 每次输出随机 \restrict / \unrestrict 令牌，比较前剔除。
        String::from_utf8_lossy(&out.stdout)
            .lines()
            .filter(|line| !line.starts_with("\\restrict") && !line.starts_with("\\unrestrict"))
            .collect::<Vec<_>>()
            .join("\n")
    }

    fn mall(&self, args: &[&str], migrations_dir: &Path) -> std::process::Output {
        self.mall_as(&self.user, args, migrations_dir)
    }

    fn mall_as(&self, user: &str, args: &[&str], migrations_dir: &Path) -> std::process::Output {
        self.mall_with_env(user, args, migrations_dir, &[])
    }

    fn mall_with_env(
        &self,
        user: &str,
        args: &[&str],
        migrations_dir: &Path,
        extra_env: &[(&str, &str)],
    ) -> std::process::Output {
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_mall"));
        cmd.args(args)
            .env("PGHOST", &self.dir)
            .env("PGPORT", PORT.to_string())
            .env("PGUSER", user)
            .env("PGDATABASE", DB)
            .env("MALL_MIGRATIONS_DIR", migrations_dir)
            .env_remove("PGPASSWORD")
            // 「未设置 PGOPTIONS」这一态必须确定：默认清掉继承值，extra_env 里显式给出的才算设置。
            .env_remove("PGOPTIONS")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        for (key, value) in extra_env {
            cmd.env(key, value);
        }
        cmd.output().expect("run mall")
    }

    fn mall_spawn(&self, args: &[&str], migrations_dir: &Path) -> Child {
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_mall"));
        cmd.args(args)
            .env("PGHOST", &self.dir)
            .env("PGPORT", PORT.to_string())
            .env("PGUSER", &self.user)
            .env("PGDATABASE", DB)
            .env("MALL_MIGRATIONS_DIR", migrations_dir)
            .env_remove("PGPASSWORD")
            .env_remove("PGOPTIONS")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        cmd.spawn().expect("spawn mall")
    }

    fn migrations_dir(&self, name: &str) -> PathBuf {
        let dir = self.dir.join(name);
        fs::create_dir_all(&dir).expect("create migrations dir");
        dir
    }
}

impl Drop for Cluster {
    fn drop(&mut self) {
        let data = self.dir.join("db");
        let data_str = data.to_str().expect("utf-8 path");
        let stopped = tool("pg_ctl", &["-D", data_str, "-m", "fast", "-w", "stop"]);
        if !stopped.status.success() {
            let _ = tool("pg_ctl", &["-D", data_str, "-m", "immediate", "-w", "stop"]);
        }
        let _ = fs::remove_dir_all(&self.dir);
    }
}

fn write_migration(dir: &Path, name: &str, sql: &str) {
    fs::write(dir.join(name), sql).expect("write migration file");
}

fn stdout_of(out: &std::process::Output) -> String {
    String::from_utf8_lossy(&out.stdout).into_owned()
}

fn stderr_of(out: &std::process::Output) -> String {
    String::from_utf8_lossy(&out.stderr).into_owned()
}

fn sha256_of(path: &Path) -> String {
    let out = tool("sha256sum", &[path.to_str().expect("utf-8 path")]);
    assert!(out.status.success(), "sha256sum failed");
    String::from_utf8_lossy(&out.stdout)
        .split_whitespace()
        .next()
        .expect("sha256 digest")
        .to_owned()
}

#[test]
fn baseline_migration_applies_and_second_run_changes_nothing() {
    let cluster = Cluster::start("baseline");
    let migrations = repo_root().join("db/migrations");
    let baseline = migrations.join("0001_baseline_v1_3.sql");
    let app_roles = migrations.join("0002_app_role_memberships.sql");

    let first = cluster.mall(&["migrate"], &migrations);
    assert_eq!(
        first.status.code(),
        Some(0),
        "stderr: {}",
        stderr_of(&first)
    );
    let out = stdout_of(&first);
    assert!(out.contains("applied 0001_baseline_v1_3"), "stdout: {out}");
    assert!(
        out.contains("applied 0002_app_role_memberships"),
        "stdout: {out}"
    );
    assert!(out.contains("advisory_lock_key="), "stdout: {out}");

    // 冻结口径：70 表 / 571 字段 / 7 个 NOLOGIN 角色 / 70 表全部启用 RLS
    assert_eq!(
        cluster.scalar("SELECT count(*) FROM information_schema.tables WHERE table_schema='mall'"),
        "70"
    );
    assert_eq!(
        cluster.scalar("SELECT count(*) FROM information_schema.columns WHERE table_schema='mall'"),
        "571"
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_roles WHERE rolname IN ('mall_buyer','mall_supplier','mall_admin','mall_finance','mall_jobs','mall_callback','mall_command') AND NOT rolcanlogin"
        ),
        "7"
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mall' AND c.relkind='r' AND c.relrowsecurity"
        ),
        "70"
    );

    // 0002：应用连接角色 mall_app（LOGIN、最小属性、无口令）与 7 条 SET-only 成员关系
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_roles WHERE rolname='mall_app' AND rolcanlogin AND NOT rolsuper \
             AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication \
             AND rolconnlimit = -1 AND rolvaliduntil IS NULL \
             AND (SELECT rolpassword IS NULL FROM pg_authid WHERE rolname='mall_app')"
        ),
        "1"
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_auth_members am \
             JOIN pg_roles gr ON gr.oid = am.roleid JOIN pg_roles mr ON mr.oid = am.member \
             WHERE mr.rolname = 'mall_app' AND gr.rolname LIKE 'mall\\_%' \
               AND NOT am.admin_option AND NOT am.inherit_option AND am.set_option"
        ),
        "7"
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_auth_members am JOIN pg_roles mr ON mr.oid = am.member \
             WHERE mr.rolname = 'mall_app'"
        ),
        "7",
        "mall_app 不得有 7 条以外的成员关系"
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace \
             CROSS JOIN LATERAL aclexplode(c.relacl) a JOIN pg_roles r ON r.oid = a.grantee \
             WHERE n.nspname = 'mall' AND r.rolname = 'mall_app'"
        ),
        "0",
        "mall_app 不得直接持有 mall 对象权限"
    );

    // 版本行：版本 / 校验和 / 应用时间 / 执行者 / 耗时
    for (version, path) in [
        ("0001_baseline_v1_3", &baseline),
        ("0002_app_role_memberships", &app_roles),
    ] {
        let rows = cluster.scalar(&format!(
            "SELECT version || '|' || checksum || '|' || (applied_at IS NOT NULL)::text || '|' || applied_by || '|' || (duration_ms >= 0)::text \
             FROM mall_meta.schema_migrations WHERE version = '{version}'"
        ));
        let fields: Vec<&str> = rows.split('|').collect();
        assert_eq!(fields.len(), 5, "rows: {rows}");
        assert_eq!(fields[0], version);
        assert_eq!(
            fields[1],
            sha256_of(path),
            "checksum 必须等于文件字节 sha256"
        );
        assert_eq!(fields[2], "true");
        assert_eq!(fields[3], cluster.user);
        assert_eq!(fields[4], "true");
    }

    let dump_before = cluster.schema_dump();
    let row_before = cluster.scalar(
        "SELECT version || '|' || checksum || '|' || applied_at::text || '|' || applied_by || '|' || duration_ms::text FROM mall_meta.schema_migrations ORDER BY version",
    );

    let second = cluster.mall(&["migrate"], &migrations);
    assert_eq!(
        second.status.code(),
        Some(0),
        "stderr: {}",
        stderr_of(&second)
    );
    let out = stdout_of(&second);
    assert!(out.contains("up to date"), "stdout: {out}");
    assert!(!out.contains("applied 0001"), "stdout: {out}");
    assert!(!out.contains("applied 0002"), "stdout: {out}");

    assert_eq!(cluster.schema_dump(), dump_before, "二次执行必须零变更");
    assert_eq!(
        cluster.scalar(
            "SELECT version || '|' || checksum || '|' || applied_at::text || '|' || applied_by || '|' || duration_ms::text FROM mall_meta.schema_migrations ORDER BY version"
        ),
        row_before
    );
    assert_eq!(
        cluster.scalar("SELECT count(*) FROM mall_meta.schema_migrations"),
        "2"
    );
}

#[test]
fn replaying_0002_is_idempotent_and_fails_closed_on_tampering() {
    let cluster = Cluster::start("replay-0002");
    let migrations = repo_root().join("db/migrations");
    let applied = cluster.mall(&["migrate"], &migrations);
    assert_eq!(
        applied.status.code(),
        Some(0),
        "stderr: {}",
        stderr_of(&applied)
    );

    let state = "SELECT (SELECT count(*) FROM pg_auth_members am JOIN pg_roles mr ON mr.oid = am.member \
                 WHERE mr.rolname = 'mall_app') || '|' || \
                 (SELECT coalesce(string_agg(gr.rolname || am.admin_option || am.inherit_option || am.set_option, ',' ORDER BY gr.rolname), '') \
                  FROM pg_auth_members am JOIN pg_roles gr ON gr.oid = am.roleid JOIN pg_roles mr ON mr.oid = am.member \
                  WHERE mr.rolname = 'mall_app') || '|' || \
                 (SELECT count(*) FROM pg_roles WHERE rolname = 'mall_app')";
    let before = cluster.scalar(state);
    assert!(before.starts_with("7|"), "state: {before}");

    // 幂等路径：直接重放两次必须成功且零变更。
    for round in 1..=2 {
        let replay = cluster.psql_file(&migrations.join("0002_app_role_memberships.sql"));
        assert_eq!(
            replay.status.code(),
            Some(0),
            "第 {round} 次重放必须成功: {}",
            String::from_utf8_lossy(&replay.stderr)
        );
        assert_eq!(cluster.scalar(state), before, "第 {round} 次重放必须零变更");
    }

    // 选项被篡改后重放：不再"修复"，必须失败并整事务回滚（状态保持篡改后的样子）。
    cluster.psql(
        DB,
        "GRANT mall_jobs TO mall_app WITH ADMIN TRUE, INHERIT TRUE, SET FALSE",
    );
    let tampered = cluster.scalar(state);
    assert_ne!(tampered, before, "篡改必须先改变状态");
    let replay = cluster.psql_file(&migrations.join("0002_app_role_memberships.sql"));
    assert_ne!(
        replay.status.code(),
        Some(0),
        "篡改后重放必须失败: {}",
        String::from_utf8_lossy(&replay.stdout)
    );
    assert_eq!(
        cluster.scalar(state),
        tampered,
        "失败重放必须零变更（整事务回滚，不得修复或新增行）"
    );
}

/// 只含 0001 的迁移目录：用于在 0002 之前构造"预存在 mall_app"的攻击/漂移状态。
fn baseline_only_migrations(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("mall-i1-02-{tag}"));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("create baseline-only dir");
    fs::copy(
        repo_root().join("db/migrations/0001_baseline_v1_3.sql"),
        dir.join("0001_baseline_v1_3.sql"),
    )
    .expect("copy 0001");
    dir
}

/// 0002 被拒绝后的回滚断言：exit 1、无 0002 版本行、mall_app 的成员关系行数不变。
fn assert_0002_rejected(
    cluster: &Cluster,
    label: &str,
    out: &std::process::Output,
    expected_member_rows: &str,
) {
    assert_eq!(
        out.status.code(),
        Some(1),
        "{label}: mall migrate 必须 exit 1，stderr: {}",
        stderr_of(out)
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM mall_meta.schema_migrations WHERE version = '0002_app_role_memberships'"
        ),
        "0",
        "{label}: 失败迁移不得写版本行"
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_auth_members am JOIN pg_roles mr ON mr.oid = am.member \
             WHERE mr.rolname = 'mall_app'"
        ),
        expected_member_rows,
        "{label}: 失败迁移不得新增或修改 mall_app 的成员关系"
    );
}

#[test]
fn migration_0002_rejects_app_role_precreated_by_external_createrole() {
    let cluster = Cluster::start("0002-hijack");
    let baseline_only = baseline_only_migrations("hijack");
    let applied = cluster.mall(&["migrate"], &baseline_only);
    assert_eq!(
        applied.status.code(),
        Some(0),
        "0001 必须先落地: {}",
        stderr_of(&applied)
    );

    // 外部 CREATEROLE 主体抢注 mall_app（带口令），并因 CREATE ROLE 自动持有 ADMIN。
    cluster.psql(DB, "CREATE ROLE outsider LOGIN CREATEROLE");
    cluster.psql(
        DB,
        "SET ROLE outsider; CREATE ROLE mall_app LOGIN PASSWORD 'attacker'; RESET ROLE",
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_auth_members am JOIN pg_roles gr ON gr.oid = am.roleid \
             JOIN pg_roles mr ON mr.oid = am.member \
             WHERE gr.rolname = 'mall_app' AND mr.rolname = 'outsider' AND am.admin_option"
        ),
        "1",
        "外部主体必须确实持有 mall_app 的 ADMIN"
    );

    let out = cluster.mall(&["migrate"], &repo_root().join("db/migrations"));
    assert_0002_rejected(&cluster, "外部 CREATEROLE 抢注", &out, "0");
    let err = stderr_of(&out);
    assert!(err.contains("mall_app"), "stderr: {err}");
}

#[test]
fn migration_0002_rejects_preexisting_app_role_with_password() {
    let cluster = Cluster::start("0002-password");
    let baseline_only = baseline_only_migrations("password");
    let applied = cluster.mall(&["migrate"], &baseline_only);
    assert_eq!(
        applied.status.code(),
        Some(0),
        "0001 必须先落地: {}",
        stderr_of(&applied)
    );

    // 属性全部干净、但已带非 NULL 口令：必须拒绝（口令不在 verify 比对范围内）。
    cluster.psql(
        DB,
        "CREATE ROLE mall_app LOGIN PASSWORD 'preexisting' NOSUPERUSER NOCREATEDB NOCREATEROLE \
         NOREPLICATION NOBYPASSRLS INHERIT CONNECTION LIMIT -1",
    );
    let out = cluster.mall(&["migrate"], &repo_root().join("db/migrations"));
    assert_0002_rejected(&cluster, "预存在非 NULL 口令", &out, "0");
    let err = stderr_of(&out);
    assert!(err.contains("password"), "stderr: {err}");
}

#[test]
fn migration_0002_rejects_preexisting_extra_membership() {
    let cluster = Cluster::start("0002-extra-member");
    let baseline_only = baseline_only_migrations("extra-member");
    let applied = cluster.mall(&["migrate"], &baseline_only);
    assert_eq!(
        applied.status.code(),
        Some(0),
        "0001 必须先落地: {}",
        stderr_of(&applied)
    );

    // 干净的 mall_app，但已持有 7 个业务角色之外的成员关系。
    cluster.psql(
        DB,
        "CREATE ROLE mall_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION \
         NOBYPASSRLS INHERIT CONNECTION LIMIT -1",
    );
    cluster.psql(DB, "CREATE ROLE zz_extra NOLOGIN");
    cluster.psql(
        DB,
        "GRANT zz_extra TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE",
    );

    let out = cluster.mall(&["migrate"], &repo_root().join("db/migrations"));
    assert_0002_rejected(&cluster, "预存在额外成员关系", &out, "1");
}

#[test]
fn migration_0002_rejects_preexisting_attribute_drift() {
    let cluster = Cluster::start("0002-drift");
    let baseline_only = baseline_only_migrations("drift");
    let applied = cluster.mall(&["migrate"], &baseline_only);
    assert_eq!(
        applied.status.code(),
        Some(0),
        "0001 必须先落地: {}",
        stderr_of(&applied)
    );

    let clean = "NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT \
                 CONNECTION LIMIT -1";
    for (label, ddl) in [
        (
            "NOINHERIT",
            "CREATE ROLE mall_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION \
             NOBYPASSRLS NOINHERIT CONNECTION LIMIT -1"
                .to_owned(),
        ),
        (
            "CONNLIMIT 5",
            "CREATE ROLE mall_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION \
             NOBYPASSRLS INHERIT CONNECTION LIMIT 5"
                .to_owned(),
        ),
        (
            "VALID UNTIL",
            format!("CREATE ROLE mall_app LOGIN {clean} VALID UNTIL '2030-01-01'"),
        ),
        (
            "rolconfig",
            format!(
                "CREATE ROLE mall_app LOGIN {clean}; ALTER ROLE mall_app SET search_path = mall"
            ),
        ),
        (
            "按库 rolconfig",
            format!(
                "CREATE ROLE mall_app LOGIN {clean}; \
                 ALTER ROLE mall_app IN DATABASE {DB} SET search_path = mall"
            ),
        ),
    ] {
        cluster.psql(DB, &ddl);
        let out = cluster.mall(&["migrate"], &repo_root().join("db/migrations"));
        assert_0002_rejected(&cluster, label, &out, "0");
        cluster.psql(DB, "DROP ROLE mall_app");
    }
}

#[test]
fn migration_0002_rejects_multi_grantor_membership_rows() {
    let cluster = Cluster::start("0002-multi-grantor");
    let baseline_only = baseline_only_migrations("multi-grantor");
    let applied = cluster.mall(&["migrate"], &baseline_only);
    assert_eq!(
        applied.status.code(),
        Some(0),
        "0001 必须先落地: {}",
        stderr_of(&applied)
    );

    // 干净的 mall_app + 另一 grantor（非超级用户 CREATEROLE，持 mall_buyer 的 ADMIN）残留的
    // admin=true / inherit=true 行：PG 权限取并集，mall_app 不 SET ROLE 即可读全表。
    cluster.psql(
        DB,
        "CREATE ROLE mall_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION \
         NOBYPASSRLS INHERIT CONNECTION LIMIT -1",
    );
    cluster.psql(DB, "CREATE ROLE zz_second_grantor LOGIN CREATEROLE");
    cluster.psql(
        DB,
        "GRANT mall_buyer TO zz_second_grantor WITH ADMIN TRUE, INHERIT FALSE, SET TRUE",
    );
    cluster.psql(
        DB,
        "SET ROLE zz_second_grantor; GRANT mall_buyer TO mall_app WITH ADMIN TRUE, INHERIT TRUE, \
         SET TRUE; RESET ROLE",
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_auth_members am JOIN pg_roles gr ON gr.oid = am.roleid \
             JOIN pg_roles mr ON mr.oid = am.member JOIN pg_roles gor ON gor.oid = am.grantor \
             WHERE mr.rolname = 'mall_app' AND gor.rolname = 'zz_second_grantor' \
               AND am.admin_option AND am.inherit_option"
        ),
        "1",
        "另一 grantor 的残留行必须确实存在"
    );

    let out = cluster.mall(&["migrate"], &repo_root().join("db/migrations"));
    assert_0002_rejected(&cluster, "多 grantor 残留行", &out, "1");
    let err = stderr_of(&out);
    assert!(err.contains("mall_buyer"), "stderr: {err}");
}

/// DBA-02 阻塞点回归（M1 / M2）：初始超级用户本人被显式授予 mall_app 的 ADMIN / INHERIT / SET 行，
/// 由**另一个**超级用户执行迁移时必须 fail-closed（不得放行任何 member = OID 10 的持有行）。
#[test]
fn migration_0002_rejects_membership_held_by_initial_superuser() {
    let cluster = Cluster::start("0002-bootstrap-holder");
    let baseline_only = baseline_only_migrations("bootstrap-holder");
    let applied = cluster.mall(&["migrate"], &baseline_only);
    assert_eq!(
        applied.status.code(),
        Some(0),
        "0001 必须先落地: {}",
        stderr_of(&applied)
    );

    let owner = cluster.user.clone();
    cluster.psql(DB, "CREATE ROLE ci_runner SUPERUSER LOGIN");
    let clean = "CREATE ROLE mall_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION \
                 NOBYPASSRLS INHERIT CONNECTION LIMIT -1";
    let snapshot = "SELECT (SELECT count(*) FROM pg_roles) || '|' || \
        (SELECT coalesce(string_agg(gr.rolname || '->' || mr.rolname || ':' || gor.rolname || ':' \
            || am.admin_option || am.inherit_option || am.set_option, ',' \
            ORDER BY gr.rolname, mr.rolname, gor.rolname), '') \
          FROM pg_auth_members am JOIN pg_roles gr ON gr.oid = am.roleid \
          JOIN pg_roles mr ON mr.oid = am.member JOIN pg_roles gor ON gor.oid = am.grantor) || '|' || \
        (SELECT count(*) FROM mall_meta.schema_migrations)";

    for (label, options) in [
        ("M1 admin=true", "ADMIN TRUE, INHERIT FALSE, SET FALSE"),
        ("M2 inherit=true", "ADMIN FALSE, INHERIT TRUE, SET TRUE"),
        ("M3 admin+set", "ADMIN TRUE, INHERIT FALSE, SET TRUE"),
        ("M4 set only", "ADMIN FALSE, INHERIT FALSE, SET TRUE"),
    ] {
        cluster.psql(DB, clean);
        cluster.psql(DB, &format!("GRANT mall_app TO {owner} WITH {options}"));
        assert_eq!(
            cluster.scalar(&format!(
                "SELECT count(*) FROM pg_auth_members am JOIN pg_roles gr ON gr.oid = am.roleid \
                 JOIN pg_roles mr ON mr.oid = am.member \
                 WHERE gr.rolname = 'mall_app' AND mr.rolname = '{owner}'"
            )),
            "1",
            "{label}: 初始超级用户持有行必须确实存在"
        );

        let before = cluster.scalar(snapshot);
        let out = cluster.mall_as(
            "ci_runner",
            &["migrate"],
            &repo_root().join("db/migrations"),
        );
        assert_eq!(
            out.status.code(),
            Some(1),
            "{label}: mall migrate 必须 exit 1，stderr: {}",
            stderr_of(&out)
        );
        assert_eq!(
            cluster.scalar(snapshot),
            before,
            "{label}: 失败迁移必须快照零变化（无 0002 版本行、无新增或被修改的成员关系）"
        );
        let err = stderr_of(&out);
        assert!(err.contains("mall_app"), "{label}: stderr: {err}");

        cluster.psql(DB, &format!("REVOKE mall_app FROM {owner}"));
        cluster.psql(DB, "DROP ROLE mall_app");
    }
}

/// QA-01 D-01 回归：初始超级用户本人被显式自授 `mall_app` 的持有行，且由**初始超级用户本人**执行迁移时
/// 也必须 fail-closed。依据：PG 17 下初始超管执行 `CREATE ROLE` 产生的 `mall_app` 持有者行是 0 条，
/// 因此其执行迁移时不存在任何合法理由放行持有者行（显式自授的 `t/f/f` 与创建者自动行形态相同，
/// 只能靠"执行者不是初始超管"排除）。低权限 CREATEROLE 创建者的自动行仍须放行。
#[test]
fn migration_0002_rejects_self_granted_holder_when_initial_superuser_executes() {
    let cluster = Cluster::start("0002-self-holder");
    let baseline_only = baseline_only_migrations("self-holder");
    let applied = cluster.mall(&["migrate"], &baseline_only);
    assert_eq!(
        applied.status.code(),
        Some(0),
        "0001 必须先落地: {}",
        stderr_of(&applied)
    );

    let owner = cluster.user.clone();
    let clean = "CREATE ROLE mall_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION \
                 NOBYPASSRLS INHERIT CONNECTION LIMIT -1";
    let snapshot = "SELECT (SELECT count(*) FROM pg_roles) || '|' || \
        (SELECT coalesce(string_agg(gr.rolname || '->' || mr.rolname || ':' || gor.rolname || ':' \
            || am.admin_option || am.inherit_option || am.set_option, ',' \
            ORDER BY gr.rolname, mr.rolname, gor.rolname), '') \
          FROM pg_auth_members am JOIN pg_roles gr ON gr.oid = am.roleid \
          JOIN pg_roles mr ON mr.oid = am.member JOIN pg_roles gor ON gor.oid = am.grantor) || '|' || \
        (SELECT count(*) FROM mall_meta.schema_migrations)";

    for (label, options) in [
        ("D1 admin=true", "ADMIN TRUE, INHERIT FALSE, SET FALSE"),
        ("D2 inherit=true", "ADMIN FALSE, INHERIT TRUE, SET TRUE"),
        ("D3 admin+set", "ADMIN TRUE, INHERIT FALSE, SET TRUE"),
        ("D4 set only", "ADMIN FALSE, INHERIT FALSE, SET TRUE"),
    ] {
        cluster.psql(DB, clean);
        cluster.psql(DB, &format!("GRANT mall_app TO {owner} WITH {options}"));
        assert_eq!(
            cluster.scalar(&format!(
                "SELECT count(*) FROM pg_auth_members am JOIN pg_roles gr ON gr.oid = am.roleid \
                 JOIN pg_roles mr ON mr.oid = am.member \
                 WHERE gr.rolname = 'mall_app' AND mr.rolname = '{owner}'"
            )),
            "1",
            "{label}: 初始超级用户自授持有行必须确实存在"
        );

        let before = cluster.scalar(snapshot);
        let out = cluster.mall(&["migrate"], &repo_root().join("db/migrations"));
        assert_eq!(
            out.status.code(),
            Some(1),
            "{label}: 初始超管本人执行也必须 exit 1，stderr: {}",
            stderr_of(&out)
        );
        assert_eq!(
            cluster.scalar(snapshot),
            before,
            "{label}: 失败迁移必须快照零变化（无 0002 版本行、无新增或被修改的成员关系）"
        );
        let err = stderr_of(&out);
        assert!(err.contains("mall_app"), "{label}: stderr: {err}");

        cluster.psql(DB, &format!("REVOKE mall_app FROM {owner}"));
        cluster.psql(DB, "DROP ROLE mall_app");
    }

    // 正向必须保持：干净且无人持有的预存在 mall_app 由初始超管执行 → 采纳并建立 7 条成员关系，
    // 且不得出现任何持有者行；登记后重跑为 up to date。
    cluster.psql(DB, clean);
    let out = cluster.mall(&["migrate"], &repo_root().join("db/migrations"));
    assert_eq!(
        out.status.code(),
        Some(0),
        "干净预存在必须被采纳: {}",
        stderr_of(&out)
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_auth_members am JOIN pg_roles mr ON mr.oid = am.member \
             WHERE mr.rolname = 'mall_app'"
        ),
        "7",
        "必须建立 7 条成员关系"
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_auth_members am JOIN pg_roles gr ON gr.oid = am.roleid \
             WHERE gr.rolname = 'mall_app'"
        ),
        "0",
        "初始超管执行时不得出现任何 mall_app 持有者行"
    );
    let again = cluster.mall(&["migrate"], &repo_root().join("db/migrations"));
    assert_eq!(
        again.status.code(),
        Some(0),
        "登记后重跑必须成功: {}",
        stderr_of(&again)
    );
    assert_eq!(
        cluster.scalar("SELECT count(*) FROM mall_meta.schema_migrations"),
        "2",
        "版本行必须保持 2 条（0001 + 0002）"
    );
}

/// 六维快照：角色、成员关系、版本行（含 applied_by）、对象属主、表 ACL、策略。
const SIX_DIM_SNAPSHOT: &str = "SELECT \
    (SELECT count(*) FROM pg_roles) || '|' || \
    (SELECT coalesce(string_agg(gr.rolname || '->' || mr.rolname || ':' || gor.rolname || ':' \
        || am.admin_option || am.inherit_option || am.set_option, ',' \
        ORDER BY gr.rolname, mr.rolname, gor.rolname), '') \
      FROM pg_auth_members am JOIN pg_roles gr ON gr.oid = am.roleid \
      JOIN pg_roles mr ON mr.oid = am.member JOIN pg_roles gor ON gor.oid = am.grantor) || '|' || \
    (SELECT coalesce(string_agg(version || ':' || checksum || ':' || applied_by, ',' ORDER BY version), '') \
      FROM mall_meta.schema_migrations) || '|' || \
    (SELECT coalesce(string_agg(c.relname || ':' || pg_get_userbyid(c.relowner), ',' ORDER BY c.relname), '') \
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'mall') || '|' || \
    (SELECT coalesce(string_agg(c.relname || ':' || coalesce(c.relacl::text, ''), ',' ORDER BY c.relname), '') \
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace \
      WHERE n.nspname = 'mall' AND c.relkind = 'r') || '|' || \
    (SELECT coalesce(string_agg(p.polname || ':' || pg_get_userbyid(p.polroles[1]), ',' ORDER BY p.polname), '') \
      FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid \
      JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'mall')";

/// Security-01 实测攻击链：`PGOPTIONS='-c role=lowpriv'` 让 current_user 变成外部预建者，
/// 其自动持有行被当成"执行者自动行"放行、版本行 applied_by 记成 lowpriv。
/// 修订五后：进程环境**存在** PGOPTIONS 即在建立任何连接之前拒绝（exit 1、不建连、无版本行、
/// 六维快照零变化）；正常环境（无 PGOPTIONS）同样必须拒绝该持有者行。
#[test]
fn migration_0002_rejects_role_switch_via_pgoptions() {
    let cluster = Cluster::start("0002-pgoptions");
    let baseline_only = baseline_only_migrations("pgoptions");
    let applied = cluster.mall(&["migrate"], &baseline_only);
    assert_eq!(
        applied.status.code(),
        Some(0),
        "0001 必须先落地: {}",
        stderr_of(&applied)
    );

    // 外部 CREATEROLE 主体预创建 mall_app，并因 CREATE ROLE 自动持有 t/f/f 的持有者行。
    cluster.psql(DB, "CREATE ROLE lowpriv LOGIN CREATEROLE");
    cluster.psql(
        DB,
        "SET ROLE lowpriv; CREATE ROLE mall_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE \
         NOREPLICATION NOBYPASSRLS INHERIT CONNECTION LIMIT -1; RESET ROLE",
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_auth_members am JOIN pg_roles gr ON gr.oid = am.roleid \
             JOIN pg_roles mr ON mr.oid = am.member JOIN pg_roles gor ON gor.oid = am.grantor \
             WHERE gr.rolname = 'mall_app' AND mr.rolname = 'lowpriv' AND gor.oid = 10 \
               AND am.admin_option AND NOT am.inherit_option AND NOT am.set_option"
        ),
        "1",
        "外部预建者的自动持有行必须确实存在"
    );

    let before = cluster.scalar(SIX_DIM_SNAPSHOT);
    let out = cluster.mall_with_env(
        &cluster.user,
        &["migrate"],
        &repo_root().join("db/migrations"),
        &[("PGOPTIONS", "-c role=lowpriv")],
    );
    assert_eq!(
        out.status.code(),
        Some(1),
        "检测到 PGOPTIONS 必须 exit 1，stderr: {}",
        stderr_of(&out)
    );
    let err = stderr_of(&out);
    assert!(
        err.contains("PGOPTIONS"),
        "stderr 必须点名 PGOPTIONS: {err}"
    );
    assert!(
        err.contains("MALL_*_CONNECT_TIMEOUT_SECS"),
        "stderr 必须给出替代参数: {err}"
    );
    assert!(
        !stdout_of(&out).contains("target host="),
        "不得建立任何连接（未打印探测结果）: {}",
        stdout_of(&out)
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM mall_meta.schema_migrations \
             WHERE version = '0002_app_role_memberships'"
        ),
        "0",
        "不得写版本行"
    );
    assert_eq!(
        cluster.scalar(SIX_DIM_SNAPSHOT),
        before,
        "六维快照必须零变化（尤其 applied_by 不得记成 lowpriv）"
    );

    // 不建连证据：PGHOST 指向不存在的 socket 目录时仍报 PGOPTIONS 拒绝，而不是连接失败。
    let no_socket = cluster.mall_with_env(
        &cluster.user,
        &["migrate"],
        &repo_root().join("db/migrations"),
        &[
            ("PGOPTIONS", "-c role=lowpriv"),
            ("PGHOST", "/nonexistent-mall-socket-dir"),
        ],
    );
    assert_eq!(
        no_socket.status.code(),
        Some(1),
        "必须 exit 1，stderr: {}",
        stderr_of(&no_socket)
    );
    assert!(
        stderr_of(&no_socket).contains("PGOPTIONS"),
        "必须仍是 PGOPTIONS 拒绝: {}",
        stderr_of(&no_socket)
    );
    assert!(
        !stderr_of(&no_socket).contains("connect:"),
        "不得尝试建连: {}",
        stderr_of(&no_socket)
    );
    assert_eq!(
        cluster.scalar(SIX_DIM_SNAPSHOT),
        before,
        "六维快照必须零变化"
    );

    // 正常环境（无 PGOPTIONS）同样必须拒绝：持有者行 member=lowpriv ≠ 认证执行者。
    let out = cluster.mall(&["migrate"], &repo_root().join("db/migrations"));
    assert_eq!(
        out.status.code(),
        Some(1),
        "正常环境也必须拒绝，stderr: {}",
        stderr_of(&out)
    );
    assert_eq!(
        cluster.scalar(SIX_DIM_SNAPSHOT),
        before,
        "六维快照必须零变化"
    );
}

/// 修订五 A：`mall migrate` 在建立任何连接之前检测进程环境是否存在 PGOPTIONS，
/// 存在即拒绝（空串也拒绝）——非零退出、不建连、零变更；未设置时正向路径照旧 exit 0。
#[test]
fn migration_rejects_pgoptions_in_every_state_before_connecting() {
    let cluster = Cluster::start("pgoptions-states");
    let baseline_only = baseline_only_migrations("pgoptions-states");
    let applied = cluster.mall(&["migrate"], &baseline_only);
    assert_eq!(
        applied.status.code(),
        Some(0),
        "0001 必须先落地: {}",
        stderr_of(&applied)
    );

    let before = cluster.scalar(SIX_DIM_SNAPSHOT);
    for (label, value) in [
        ("-c role=lowpriv", "-c role=lowpriv"),
        ("-c statement_timeout=1", "-c statement_timeout=1"),
        ("空串", ""),
    ] {
        let out = cluster.mall_with_env(
            &cluster.user,
            &["migrate"],
            &repo_root().join("db/migrations"),
            &[("PGOPTIONS", value)],
        );
        assert_eq!(
            out.status.code(),
            Some(1),
            "{label}: 必须 exit 1，stderr: {}",
            stderr_of(&out)
        );
        let err = stderr_of(&out);
        assert!(err.contains("PGOPTIONS"), "{label}: stderr: {err}");
        assert!(
            err.contains("MALL_*_CONNECT_TIMEOUT_SECS"),
            "{label}: stderr: {err}"
        );
        assert!(
            !stdout_of(&out).contains("target host="),
            "{label}: 不得建立任何连接: {}",
            stdout_of(&out)
        );
        assert_eq!(
            cluster.scalar(SIX_DIM_SNAPSHOT),
            before,
            "{label}: 六维快照必须零变化"
        );
        assert_eq!(
            cluster.scalar("SELECT count(*) FROM mall_meta.schema_migrations"),
            "1",
            "{label}: 不得写 0002 版本行"
        );

        // 只读模式同样必须在建连前拒绝。
        let status = cluster.mall_with_env(
            &cluster.user,
            &["migrate", "--status"],
            &repo_root().join("db/migrations"),
            &[("PGOPTIONS", value)],
        );
        assert_eq!(
            status.status.code(),
            Some(1),
            "{label}: --status 也必须 exit 1，stderr: {}",
            stderr_of(&status)
        );
        assert!(
            stderr_of(&status).contains("PGOPTIONS"),
            "{label}: --status stderr: {}",
            stderr_of(&status)
        );
    }

    // 未设置 PGOPTIONS 时正向路径照旧 exit 0。
    let ok = cluster.mall(&["migrate"], &repo_root().join("db/migrations"));
    assert_eq!(
        ok.status.code(),
        Some(0),
        "未设置 PGOPTIONS 时正向路径必须 exit 0: {}",
        stderr_of(&ok)
    );
    assert_eq!(
        cluster.scalar("SELECT count(*) FROM mall_meta.schema_migrations"),
        "2",
        "必须登记 0001 + 0002"
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_auth_members am JOIN pg_roles mr ON mr.oid = am.member \
             WHERE mr.rolname = 'mall_app'"
        ),
        "7",
        "必须建立 7 条成员关系"
    );
}

/// 会话内身份切换（SET ROLE / SET SESSION AUTHORIZATION）后直接重放 0002：
/// SQL 侧守卫必须拒绝，且六维快照零变化。
#[test]
fn migration_0002_rejects_in_session_role_switch() {
    let cluster = Cluster::start("0002-session-switch");
    let baseline_only = baseline_only_migrations("session-switch");
    let applied = cluster.mall(&["migrate"], &baseline_only);
    assert_eq!(
        applied.status.code(),
        Some(0),
        "0001 必须先落地: {}",
        stderr_of(&applied)
    );

    cluster.psql(DB, "CREATE ROLE lowpriv LOGIN CREATEROLE");
    cluster.psql(
        DB,
        "CREATE ROLE mall_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION \
         NOBYPASSRLS INHERIT CONNECTION LIMIT -1",
    );
    let before = cluster.scalar(SIX_DIM_SNAPSHOT);
    let body = fs::read_to_string(repo_root().join("db/migrations/0002_app_role_memberships.sql"))
        .expect("read 0002");

    for (label, prefix) in [
        ("SET ROLE", "SET ROLE lowpriv;"),
        (
            "SET SESSION AUTHORIZATION",
            "SET SESSION AUTHORIZATION lowpriv;",
        ),
    ] {
        let path = std::env::temp_dir().join(format!(
            "mall-i1-02-{}.sql",
            label.to_lowercase().replace(' ', "-")
        ));
        fs::write(&path, format!("{prefix}\n{body}")).expect("write switch script");
        let out = cluster.psql_file(&path);
        assert_ne!(
            out.status.code(),
            Some(0),
            "{label}: 身份切换后重放必须失败: {}",
            String::from_utf8_lossy(&out.stdout)
        );
        assert_eq!(
            cluster.scalar(SIX_DIM_SNAPSHOT),
            before,
            "{label}: 六维快照必须零变化"
        );
        if label == "SET ROLE" {
            let err = String::from_utf8_lossy(&out.stderr);
            assert!(
                err.contains("session_user"),
                "SET ROLE 必须被会话身份守卫拒绝: {err}"
            );
        }
    }
}

/// 修订五 B：超管会话 `SET SESSION AUTHORIZATION <另一超管>` 后重放 0002 必须失败、零变更。
/// 依据：SA 切换同时改写 `session_user` 与 `current_user`，`current_user` / `role` 守卫无法发现
/// （旧行为 rc=0、落地 7 条成员关系行）；`pg_stat_activity.usename` 记录连接认证用户，不随 SA 变化。
#[test]
fn migration_0002_rejects_session_authorization_to_another_superuser() {
    let cluster = Cluster::start("0002-sa-superuser");
    let baseline_only = baseline_only_migrations("sa-superuser");
    let applied = cluster.mall(&["migrate"], &baseline_only);
    assert_eq!(
        applied.status.code(),
        Some(0),
        "0001 必须先落地: {}",
        stderr_of(&applied)
    );

    cluster.psql(DB, "CREATE ROLE sa_target SUPERUSER LOGIN");
    let before = cluster.scalar(SIX_DIM_SNAPSHOT);
    let body = fs::read_to_string(repo_root().join("db/migrations/0002_app_role_memberships.sql"))
        .expect("read 0002");
    let path = std::env::temp_dir().join("mall-i1-02-sa-superuser.sql");
    fs::write(
        &path,
        format!("SET SESSION AUTHORIZATION sa_target;\n{body}"),
    )
    .expect("write sa script");

    let out = cluster.psql_file(&path);
    assert_ne!(
        out.status.code(),
        Some(0),
        "SA 切换后重放必须失败: {}",
        String::from_utf8_lossy(&out.stdout)
    );
    let err = String::from_utf8_lossy(&out.stderr);
    assert!(
        err.contains("SET SESSION AUTHORIZATION is not allowed"),
        "必须被 usename 判据拒绝: {err}"
    );
    assert_eq!(
        cluster.scalar(SIX_DIM_SNAPSHOT),
        before,
        "六维快照必须零变化（不得落地 7 条成员关系行）"
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_auth_members am JOIN pg_roles mr ON mr.oid = am.member \
             WHERE mr.rolname = 'mall_app'"
        ),
        "0",
        "不得落地任何 mall_app 成员关系行"
    );
    assert_eq!(
        cluster.scalar("SELECT count(*) FROM pg_roles WHERE rolname = 'mall_app'"),
        "0",
        "不得创建 mall_app"
    );

    // 反向对照：不切换身份时同一脚本必须成功（证明拒绝来自 SA 切换而不是脚本本身）。
    let plain = cluster.psql_file(&repo_root().join("db/migrations/0002_app_role_memberships.sql"));
    assert!(
        plain.status.success(),
        "不切换身份时重放必须成功: {}",
        String::from_utf8_lossy(&plain.stderr)
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_auth_members am JOIN pg_roles mr ON mr.oid = am.member \
             WHERE mr.rolname = 'mall_app'"
        ),
        "7",
        "正向重放必须建立 7 条成员关系"
    );
}

#[test]
fn tampered_checksum_fails_without_touching_the_database() {
    let cluster = Cluster::start("tamper");
    let migrations = cluster.migrations_dir("migrations");
    write_migration(&migrations, "0001_ok.sql", "CREATE TABLE t1(id int);\n");

    let first = cluster.mall(&["migrate"], &migrations);
    assert_eq!(
        first.status.code(),
        Some(0),
        "stderr: {}",
        stderr_of(&first)
    );

    let dump_before = cluster.schema_dump();
    let path = migrations.join("0001_ok.sql");
    let mut tampered = fs::read_to_string(&path).expect("read migration");
    tampered.push_str("-- tampered after apply\n");
    fs::write(&path, tampered).expect("write tampered migration");

    let second = cluster.mall(&["migrate"], &migrations);
    assert_ne!(second.status.code(), Some(0), "篡改校验和必须失败");
    let err = stderr_of(&second);
    assert!(err.contains("checksum"), "stderr: {err}");
    assert!(err.contains("0001_ok"), "stderr: {err}");

    assert_eq!(cluster.schema_dump(), dump_before, "失败不得改动数据库");
    assert_eq!(
        cluster.scalar("SELECT count(*) FROM mall_meta.schema_migrations"),
        "1"
    );
}

#[test]
fn gap_in_numbering_fails_before_any_change() {
    let cluster = Cluster::start("gap");
    let migrations = cluster.migrations_dir("migrations");
    write_migration(&migrations, "0001_first.sql", "CREATE TABLE t1(id int);\n");
    write_migration(&migrations, "0003_third.sql", "CREATE TABLE t3(id int);\n");

    let out = cluster.mall(&["migrate"], &migrations);
    assert_ne!(out.status.code(), Some(0), "跳号必须失败");
    let err = stderr_of(&out);
    assert!(err.contains("gap"), "stderr: {err}");
    assert!(err.contains("0003"), "stderr: {err}");

    assert_eq!(
        cluster.scalar("SELECT to_regclass('mall_meta.schema_migrations') IS NULL"),
        "t",
        "跳号必须在任何写入前失败"
    );
    assert_eq!(
        cluster.scalar("SELECT to_regclass('public.t1') IS NULL"),
        "t"
    );
}

#[test]
fn concurrent_migrates_apply_exactly_once() {
    let cluster = Cluster::start("concurrent");
    let migrations = cluster.migrations_dir("migrations");
    // pg_sleep 只用于保证两个进程的窗口重叠；断言不依赖先后顺序。
    write_migration(
        &migrations,
        "0001_slow.sql",
        "CREATE TABLE t_concurrent(id int);\nINSERT INTO t_concurrent SELECT g FROM generate_series(1,50000) g;\nSELECT pg_sleep(1.5);\n",
    );

    let first = cluster.mall_spawn(&["migrate"], &migrations);
    let second = cluster.mall_spawn(&["migrate"], &migrations);
    let first_out = first.wait_with_output().expect("wait first");
    let second_out = second.wait_with_output().expect("wait second");

    let applied = [&first_out, &second_out]
        .iter()
        .filter(|out| stdout_of(out).contains("applied 0001_slow"))
        .count();
    assert_eq!(applied, 1, "只能有一个进程执行迁移");

    for out in [&first_out, &second_out] {
        if out.status.code() != Some(0) {
            let err = stderr_of(out);
            assert!(
                err.contains("advisory lock"),
                "非零退出必须是取锁失败: {err}"
            );
        }
    }

    assert_eq!(
        cluster.scalar("SELECT count(*) FROM mall_meta.schema_migrations"),
        "1"
    );
    assert_eq!(cluster.scalar("SELECT count(*) FROM t_concurrent"), "50000");
}

#[test]
fn held_advisory_lock_makes_migrate_fail_fast() {
    let cluster = Cluster::start("lock");
    let migrations = cluster.migrations_dir("migrations");
    write_migration(&migrations, "0001_ok.sql", "CREATE TABLE t1(id int);\n");

    let status = cluster.mall(&["migrate", "--status"], &migrations);
    assert_eq!(
        status.status.code(),
        Some(0),
        "stderr: {}",
        stderr_of(&status)
    );
    let key = stdout_of(&status)
        .split("advisory_lock_key=")
        .nth(1)
        .and_then(|rest| rest.split_whitespace().next())
        .and_then(|raw| raw.parse::<i64>().ok())
        .expect("status 输出必须包含 advisory_lock_key");

    // 由 psql 持有会话级 advisory lock；轮询 pg_locks 确认已获取，不靠固定 sleep 推断。
    let mut holder = Command::new("psql")
        .args([
            "-X",
            "-q",
            "-A",
            "-t",
            "-h",
            cluster.dir.to_str().expect("utf-8 path"),
            "-p",
            &PORT.to_string(),
            "-U",
            &cluster.user,
            "-d",
            DB,
            "-c",
            &format!("SELECT pg_advisory_lock({key}); SELECT pg_sleep(30);"),
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn psql lock holder");

    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        let held = cluster.scalar(&format!(
            "SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND ((classid::bigint << 32) | objid::bigint) = {key}"
        ));
        if held == "1" {
            break;
        }
        assert!(
            Instant::now() < deadline,
            "psql 未在超时内取得 advisory lock"
        );
        std::thread::sleep(Duration::from_millis(50));
    }

    let out = cluster.mall(&["migrate"], &migrations);
    assert_ne!(out.status.code(), Some(0), "取不到锁必须立即失败");
    let err = stderr_of(&out);
    assert!(err.contains("advisory lock"), "stderr: {err}");
    assert_eq!(
        cluster.scalar("SELECT to_regclass('mall_meta.schema_migrations') IS NULL"),
        "t",
        "取锁失败不得写入任何对象"
    );

    let _ = holder.kill();
    let _ = holder.wait();
}

#[test]
fn failed_migration_leaves_no_half_applied_state() {
    let cluster = Cluster::start("failure");
    let migrations = cluster.migrations_dir("migrations");
    write_migration(&migrations, "0001_ok.sql", "CREATE TABLE t1(id int);\n");
    write_migration(
        &migrations,
        "0002_bad.sql",
        "CREATE TABLE t2(id int);\nINSERT INTO t2 VALUES (1);\nSELECT 1/0;\n",
    );

    let out = cluster.mall(&["migrate"], &migrations);
    assert_ne!(out.status.code(), Some(0), "执行失败必须非零退出");
    let err = stderr_of(&out);
    assert!(err.contains("0002_bad"), "stderr: {err}");

    assert_eq!(
        cluster.scalar("SELECT count(*) FROM mall_meta.schema_migrations"),
        "1",
        "只允许已提交的 0001 留在版本表"
    );
    assert_eq!(
        cluster.scalar("SELECT version FROM mall_meta.schema_migrations"),
        "0001_ok"
    );
    assert_eq!(
        cluster.scalar("SELECT to_regclass('public.t2') IS NULL"),
        "t",
        "失败版本必须整体回滚"
    );
    assert_eq!(
        cluster.scalar("SELECT to_regclass('public.t1') IS NULL"),
        "f"
    );
}

#[test]
fn migration_file_with_transaction_statements_is_rejected() {
    let cluster = Cluster::start("wrapper");
    let migrations = cluster.migrations_dir("migrations");
    write_migration(
        &migrations,
        "0001_wrapped.sql",
        "BEGIN;\nCREATE TABLE t1(id int);\nCOMMIT;\n",
    );

    let out = cluster.mall(&["migrate"], &migrations);
    assert_ne!(out.status.code(), Some(0), "自带事务语句必须被拒绝");
    let err = stderr_of(&out);
    assert!(err.contains("BEGIN"), "stderr: {err}");
    assert_eq!(
        cluster.scalar("SELECT to_regclass('public.t1') IS NULL"),
        "t"
    );
    assert_eq!(
        cluster.scalar("SELECT to_regclass('mall_meta.schema_migrations') IS NULL"),
        "t"
    );
}

#[test]
fn status_and_dry_run_are_read_only() {
    let cluster = Cluster::start("readonly");
    let migrations = cluster.migrations_dir("migrations");
    write_migration(&migrations, "0001_ok.sql", "CREATE TABLE t1(id int);\n");

    let status = cluster.mall(&["migrate", "--status"], &migrations);
    assert_eq!(
        status.status.code(),
        Some(0),
        "stderr: {}",
        stderr_of(&status)
    );
    let out = stdout_of(&status);
    assert!(out.contains("pending 0001_ok"), "stdout: {out}");

    let dry = cluster.mall(&["migrate", "--dry-run"], &migrations);
    assert_eq!(dry.status.code(), Some(0), "stderr: {}", stderr_of(&dry));
    let out = stdout_of(&dry);
    assert!(out.contains("would apply 1"), "stdout: {out}");

    assert_eq!(
        cluster.scalar("SELECT to_regclass('mall_meta.schema_migrations') IS NULL"),
        "t",
        "只读模式不得创建版本表"
    );
    assert_eq!(
        cluster.scalar("SELECT to_regclass('public.t1') IS NULL"),
        "t"
    );
}

#[test]
fn tcp_host_is_refused_before_any_connection() {
    let cluster = Cluster::start("tcprefuse");
    let migrations = cluster.migrations_dir("migrations");
    write_migration(&migrations, "0001_ok.sql", "CREATE TABLE t1(id int);\n");

    let out = Command::new(env!("CARGO_BIN_EXE_mall"))
        .args(["migrate"])
        .env("PGHOST", "127.0.0.1")
        .env("PGPORT", PORT.to_string())
        .env("PGUSER", &cluster.user)
        .env("PGDATABASE", DB)
        .env("MALL_MIGRATIONS_DIR", &migrations)
        .env_remove("PGPASSWORD")
        .output()
        .expect("run mall over tcp");
    assert_ne!(out.status.code(), Some(0), "TCP host 必须被拒绝");
    let err = stderr_of(&out);
    assert!(err.contains("refusing"), "stderr: {err}");
    assert!(err.contains("Unix socket"), "stderr: {err}");
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_stat_activity WHERE application_name LIKE 'mall-migrate%'"
        ),
        "0",
        "拒绝路径不得建立任何连接"
    );
    assert_eq!(
        cluster.scalar("SELECT to_regclass('mall_meta.schema_migrations') IS NULL"),
        "t"
    );

    let ok = cluster.mall(&["migrate"], &migrations);
    assert_eq!(ok.status.code(), Some(0), "stderr: {}", stderr_of(&ok));
    assert_eq!(
        cluster.scalar("SELECT to_regclass('public.t1') IS NULL"),
        "f",
        "Unix socket 连接必须仍然正常"
    );
}

#[test]
fn script_referencing_advisory_locks_is_rejected_and_never_unlocks() {
    let cluster = Cluster::start("advisoryscript");
    let migrations = cluster.migrations_dir("migrations");
    write_migration(
        &migrations,
        "0001_unlock.sql",
        "CREATE TABLE t_unlock(id int);\nSELECT pg_advisory_unlock_all();\nSELECT pg_sleep(2);\n",
    );

    let first = cluster.mall_spawn(&["migrate"], &migrations);
    let second = cluster.mall_spawn(&["migrate"], &migrations);
    let first_out = first.wait_with_output().expect("wait first");
    let second_out = second.wait_with_output().expect("wait second");

    for out in [&first_out, &second_out] {
        assert_ne!(
            out.status.code(),
            Some(0),
            "脚本引用 advisory lock 函数必须被静态拒绝"
        );
        let err = stderr_of(out);
        assert!(err.contains("advisory"), "stderr: {err}");
    }

    assert_eq!(
        cluster.scalar("SELECT count(*) FROM pg_locks WHERE locktype = 'advisory'"),
        "0",
        "任何进程都不得取得或释放迁移锁"
    );
    assert_eq!(
        cluster.scalar("SELECT to_regclass('mall_meta.schema_migrations') IS NULL"),
        "t"
    );
    assert_eq!(
        cluster.scalar("SELECT to_regclass('public.t_unlock') IS NULL"),
        "t",
        "被拒绝的脚本不得执行"
    );
}

#[test]
fn advisory_lock_is_held_on_a_dedicated_connection() {
    let cluster = Cluster::start("lockconn");
    let migrations = cluster.migrations_dir("migrations");
    write_migration(
        &migrations,
        "0001_slow.sql",
        "CREATE TABLE t_lock_probe(id int);\nSELECT pg_sleep(3);\n",
    );

    let status = cluster.mall(&["migrate", "--status"], &migrations);
    assert_eq!(
        status.status.code(),
        Some(0),
        "stderr: {}",
        stderr_of(&status)
    );
    let key = stdout_of(&status)
        .split("advisory_lock_key=")
        .nth(1)
        .and_then(|rest| rest.split_whitespace().next())
        .and_then(|raw| raw.parse::<i64>().ok())
        .expect("status 输出必须包含 advisory_lock_key");

    let runner = cluster.mall_spawn(&["migrate"], &migrations);

    let deadline = Instant::now() + Duration::from_secs(20);
    let holder = loop {
        let row = cluster.scalar(&format!(
            "SELECT coalesce((SELECT a.application_name || '|' || replace(a.query, E'\\n', ' ') \
             FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid \
             WHERE l.locktype = 'advisory' AND ((l.classid::bigint << 32) | l.objid::bigint) = {key}), 'none') \
             || '#' || (SELECT count(*) FROM pg_stat_activity \
             WHERE application_name = 'mall-migrate' AND query LIKE '%pg_sleep%')"
        ));
        let (holder, workers) = row.split_once('#').expect("probe row");
        if holder != "none" && workers == "1" {
            break holder.to_owned();
        }
        assert!(
            Instant::now() < deadline,
            "未在超时内观察到锁与工作连接: {row}"
        );
        std::thread::sleep(Duration::from_millis(50));
    };

    let (holder_app, holder_query) = holder.split_once('|').expect("holder row");
    assert_eq!(holder_app, "mall-migrate-lock", "迁移锁必须握在专用连接上");
    assert!(
        !holder_query.contains("pg_sleep"),
        "锁连接不得执行迁移脚本: {holder_query}"
    );

    let second = cluster.mall(&["migrate"], &migrations);
    assert_ne!(second.status.code(), Some(0), "第二进程必须失败");
    assert!(
        stderr_of(&second).contains("advisory lock"),
        "stderr: {}",
        stderr_of(&second)
    );

    let out = runner.wait_with_output().expect("wait runner");
    assert_eq!(out.status.code(), Some(0), "stderr: {}", stderr_of(&out));
    assert_eq!(
        cluster.scalar("SELECT count(*) FROM mall_meta.schema_migrations"),
        "1"
    );
}

#[test]
fn session_settings_do_not_leak_between_migrations() {
    let cluster = Cluster::start("guc");
    let migrations = cluster.migrations_dir("migrations");
    write_migration(
        &migrations,
        "0001_guc.sql",
        "CREATE TABLE t1(id int);\nSET TimeZone='Asia/Shanghai';\nSET DateStyle='SQL, DMY';\n",
    );
    write_migration(
        &migrations,
        "0002_date.sql",
        "CREATE TABLE t2(d date);\nINSERT INTO t2 VALUES ('01/02/2026');\n",
    );

    let out = cluster.mall(&["migrate"], &migrations);
    assert_eq!(out.status.code(), Some(0), "stderr: {}", stderr_of(&out));
    assert_eq!(
        cluster.scalar("SELECT to_char(d, 'YYYY-MM-DD') FROM t2"),
        "2026-01-02",
        "0001 的 DateStyle='SQL, DMY' 不得影响 0002"
    );
    assert_eq!(
        cluster.scalar("SELECT count(*) FROM mall_meta.schema_migrations"),
        "2"
    );
}

#[test]
fn symlinked_migration_file_is_rejected_without_execution() {
    let cluster = Cluster::start("symlink");
    let migrations = cluster.migrations_dir("migrations");
    let outside = cluster.dir.join("outside.sql");
    fs::write(&outside, "CREATE TABLE t_symlink_target(id int);\n").expect("write outside file");
    std::os::unix::fs::symlink(&outside, migrations.join("0001_link.sql")).expect("create symlink");

    let out = cluster.mall(&["migrate"], &migrations);
    assert_ne!(out.status.code(), Some(0), "符号链接必须被拒绝");
    let err = stderr_of(&out);
    assert!(err.contains("symbolic link"), "stderr: {err}");
    assert_eq!(
        cluster.scalar("SELECT to_regclass('public.t_symlink_target') IS NULL"),
        "t",
        "链接目标不得被执行"
    );
    assert_eq!(
        cluster.scalar("SELECT to_regclass('mall_meta.schema_migrations') IS NULL"),
        "t"
    );
}
