//! I0-04 `mall verify` 集成测试：每项用例自建独立临时 PostgreSQL 17 集群
//! （私有数据目录 700、私有 Unix socket、关闭 TCP、当前 OS 用户为测试超级用户），
//! 退出时停库并删除目录。缺库（找不到 initdb/pg_ctl/psql）直接判失败，不跳过。

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};

const PORT: u16 = 55441;
const DB: &str = "mall_verify_test";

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

/// 从目录基线读取基线属主角色名（预期输出中的 owner 名称以此为准）。
fn expected_baseline_owner() -> String {
    let path = repo_root().join("db/verify/expected_catalog.txt");
    let text = fs::read_to_string(&path).expect("read expected catalog");
    text.lines()
        .find_map(|line| line.strip_prefix("schema\tmall\t").map(str::to_owned))
        .expect("schema mall owner in expected catalog")
}

fn tool(name: &str, args: &[&str]) -> Output {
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
            "hope-i0-04-verify-{label}-{}-{}",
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
            "-k {} -h '' -p {PORT} -c shared_buffers=16MB -c max_connections=20",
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
        cluster.psql("postgres", &format!("CREATE DATABASE {DB}"));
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

    fn mall(&self, args: &[&str]) -> Output {
        self.mall_as(&self.user, args)
    }

    fn mall_as(&self, user: &str, args: &[&str]) -> Output {
        self.mall_with_env(user, args, &[])
    }

    fn mall_with_env(&self, user: &str, args: &[&str], extra_env: &[(&str, &str)]) -> Output {
        let migrations = repo_root().join("db/migrations");
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_mall"));
        cmd.args(args)
            .env("PGHOST", &self.dir)
            .env("PGPORT", PORT.to_string())
            .env("PGUSER", user)
            .env("PGDATABASE", DB)
            .env("MALL_MIGRATIONS_DIR", migrations)
            .env_remove("PGPASSWORD")
            // 「未设置 PGOPTIONS」这一态必须确定：默认清掉继承值，extra_env 里显式给出的才算设置。
            .env_remove("PGOPTIONS")
            .current_dir(repo_root())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        for (key, value) in extra_env {
            cmd.env(key, value);
        }
        cmd.output().expect("run mall")
    }

    /// 动态读取当前库中 mall.audit 的真实属主（即迁移执行者角色）。
    fn owner(&self) -> String {
        self.scalar(
            "SELECT tableowner FROM pg_tables WHERE schemaname='mall' AND tablename='audit'",
        )
    }

    fn ensure_superuser_role(&self, role: &str) {
        if role == self.user {
            return;
        }
        let escaped = role.replace('\'', "''");
        let exists = self.scalar(&format!(
            "SELECT count(*) FROM pg_roles WHERE rolname = '{escaped}'"
        ));
        if exists == "0" {
            let quoted = role.replace('"', "\"\"");
            self.psql(
                "postgres",
                &format!(
                    "CREATE ROLE \"{quoted}\" SUPERUSER LOGIN CREATEROLE CREATEDB REPLICATION BYPASSRLS"
                ),
            );
        }
    }

    fn migrate_baseline(&self) {
        self.migrate_baseline_as(&self.user);
    }

    fn migrate_baseline_as(&self, user: &str) {
        self.ensure_superuser_role(user);
        let out = self.mall_as(user, &["migrate"]);
        assert_eq!(
            out.status.code(),
            Some(0),
            "migrate as {user} failed: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        assert_eq!(
            self.scalar("SELECT count(*) FROM information_schema.tables WHERE table_schema='mall'"),
            "70"
        );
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

fn stdout_of(out: &Output) -> String {
    String::from_utf8_lossy(&out.stdout).into_owned()
}

fn stderr_of(out: &Output) -> String {
    String::from_utf8_lossy(&out.stderr).into_owned()
}

/// 修订五 A：`mall verify` 在建立任何连接之前检测进程环境是否存在 PGOPTIONS，存在即拒绝
/// （空串也拒绝）——非零退出、不建连、不执行 `B2B-Verify.sql`、零变更；
/// 异常状态仍由未设置 PGOPTIONS 的正常环境检出（exit 3）。
#[test]
fn verify_rejects_pgoptions_before_connecting() {
    let cluster = Cluster::start("pgoptions");
    cluster.migrate_baseline();

    let ok = cluster.mall(&["verify"]);
    assert_eq!(
        ok.status.code(),
        Some(0),
        "基线必须通过: {}",
        stderr_of(&ok)
    );

    // 注入一条非预期的持有者行：低权限主体持 mall_app 的 ADMIN。
    cluster.psql(DB, "CREATE ROLE lowpriv LOGIN CREATEROLE");
    cluster.psql(
        DB,
        "GRANT mall_app TO lowpriv WITH ADMIN TRUE, INHERIT FALSE, SET FALSE",
    );

    let detected = cluster.mall(&["verify"]);
    assert_eq!(
        detected.status.code(),
        Some(3),
        "必须检测到多余持有者行: {}",
        stderr_of(&detected)
    );
    assert!(
        stderr_of(&detected).contains("mall_app -> lowpriv"),
        "必须点名多余的持有者行: {}",
        stderr_of(&detected)
    );

    let snapshot = "SELECT (SELECT count(*) FROM mall.users) || '|' || \
        (SELECT count(*) FROM mall.orders) || '|' || \
        (SELECT count(*) FROM mall.receipts) || '|' || \
        (SELECT count(*) FROM pg_roles) || '|' || \
        (SELECT count(*) FROM pg_auth_members)";
    let before = cluster.scalar(snapshot);

    for (label, value) in [
        ("-c role=lowpriv", "-c role=lowpriv"),
        ("-c statement_timeout=1", "-c statement_timeout=1"),
        ("空串", ""),
    ] {
        let out = cluster.mall_with_env(&cluster.user, &["verify"], &[("PGOPTIONS", value)]);
        assert_eq!(
            out.status.code(),
            Some(2),
            "{label}: 必须以环境拒绝退出码 2 拒绝，stderr: {}",
            stderr_of(&out)
        );
        let err = stderr_of(&out);
        assert!(err.contains("PGOPTIONS"), "{label}: stderr: {err}");
        assert!(
            err.contains("MALL_*_CONNECT_TIMEOUT_SECS"),
            "{label}: stderr: {err}"
        );
        let stdout = stdout_of(&out);
        assert!(
            !stdout.contains("B2B-Verify.sql"),
            "{label}: 不得执行 B2B-Verify.sql: {stdout}"
        );
        assert_eq!(cluster.scalar(snapshot), before, "{label}: 状态必须零变化");
    }

    // 不建连证据：PGHOST 指向不存在的 socket 目录时仍报 PGOPTIONS 拒绝，而不是连接失败。
    let no_socket = cluster.mall_with_env(
        &cluster.user,
        &["verify"],
        &[
            ("PGOPTIONS", "-c role=lowpriv"),
            ("PGHOST", "/nonexistent-mall-socket-dir"),
        ],
    );
    assert_eq!(
        no_socket.status.code(),
        Some(2),
        "必须 exit 2，stderr: {}",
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

    // 未设置 PGOPTIONS 时异常状态照旧检出。
    let again = cluster.mall(&["verify"]);
    assert_eq!(
        again.status.code(),
        Some(3),
        "未设置 PGOPTIONS 时必须仍检出多余持有者行: {}",
        stderr_of(&again)
    );
}

#[test]
fn verify_passes_on_migrated_database_and_script_rolls_back() {
    let cluster = Cluster::start("pass");
    cluster.migrate_baseline();

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(0), "stderr: {}", stderr_of(&out));
    let stdout = stdout_of(&out);
    assert!(
        stdout.contains("B2B-Verify.sql passed and rolled back"),
        "stdout: {stdout}"
    );
    assert!(
        stdout.contains(
            "OK (70 tables, 571 columns, 451 constraints, 135 policies, 9 roles, \
             70 RLS enabled+forced, 851 table grants, 14 column grants, 201 indexes, \
             43 triggers, 20 functions, 27 function grants, 9 schema grants, \
             0 default ACLs, 7 role memberships)"
        ),
        "stdout: {stdout}"
    );

    // Verify 脚本自带的 ROLLBACK 必须生效：脚本插入的测试行不得残留。
    assert_eq!(cluster.scalar("SELECT count(*) FROM mall.users"), "0");
    assert_eq!(cluster.scalar("SELECT count(*) FROM mall.orders"), "0");
    assert_eq!(cluster.scalar("SELECT count(*) FROM mall.receipts"), "0");
}

#[test]
fn verify_reports_script_failure_on_empty_database() {
    let cluster = Cluster::start("empty");

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(1), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("B2B-Verify.sql script failed"),
        "stderr: {stderr}"
    );
    assert!(stderr.contains("mall verify:"), "stderr: {stderr}");
}

#[test]
fn verify_reports_catalog_mismatch_when_column_is_renamed() {
    let cluster = Cluster::start("mismatch");
    cluster.migrate_baseline();
    // 改坏一个 Verify 脚本未触碰的字段名：列数仍为 571，只能靠目录清单逐项比对检出。
    cluster.psql(
        DB,
        "ALTER TABLE mall.applications RENAME COLUMN business_profile TO business_profile_broken",
    );

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(stderr.contains("catalog mismatch"), "stderr: {stderr}");
    assert!(
        stderr.contains("missing column: mall.applications.business_profile"),
        "stderr: {stderr}"
    );
    assert!(
        stderr.contains("unexpected column: mall.applications.business_profile_broken"),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_policy_condition_is_rewritten() {
    let cluster = Cluster::start("policy-rewrite");
    cluster.migrate_baseline();
    cluster.psql(
        DB,
        "ALTER POLICY own_lines ON mall.cart_lines USING (true) WITH CHECK (true)",
    );

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("policy changed: mall.cart_lines.own_lines"),
        "stderr: {stderr}"
    );
    assert!(stderr.contains("using: expected"), "stderr: {stderr}");
    assert!(stderr.contains("found true"), "stderr: {stderr}");
}

#[test]
fn verify_reports_mismatch_when_merchant_policies_are_dropped() {
    let cluster = Cluster::start("policy-drop");
    cluster.migrate_baseline();
    cluster.psql(
        DB,
        "DO $$ DECLARE p record; BEGIN \
         FOR p IN SELECT policyname FROM pg_policies \
                  WHERE schemaname = 'mall' AND tablename = 'merchants' LOOP \
             EXECUTE format('DROP POLICY %I ON mall.merchants', p.policyname); \
         END LOOP; END $$",
    );

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("missing policy: mall.merchants.coordinated"),
        "stderr: {stderr}"
    );
    assert!(
        stderr.contains("missing policy: mall.merchants.mall_admin"),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_table_grant_is_revoked() {
    let cluster = Cluster::start("grant-revoke");
    cluster.migrate_baseline();
    // 基线中 mall.audit 对 mall_command 有 SELECT 授权；收回后必须被 ACL 清单检出。
    cluster.psql(DB, "REVOKE SELECT ON mall.audit FROM mall_command");

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("missing table grant: mall.audit SELECT to mall_command"),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_column_type_is_narrowed() {
    let cluster = Cluster::start("type-narrow");
    cluster.migrate_baseline();
    cluster.psql(
        DB,
        "ALTER TABLE mall.audit ALTER COLUMN action TYPE varchar(4)",
    );

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains(
            "column type changed: mall.audit.action: expected text, found character varying(4)"
        ),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_check_constraint_is_dropped() {
    let cluster = Cluster::start("constraint-drop");
    cluster.migrate_baseline();
    cluster.psql(
        DB,
        "ALTER TABLE mall.attempts DROP CONSTRAINT attempts_attempt_no_check",
    );

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("missing constraint: mall.attempts.attempts_attempt_no_check"),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_table_owner_is_changed() {
    let baseline = expected_baseline_owner();
    let cluster = Cluster::start("owner-change");
    cluster.migrate_baseline();
    cluster.psql(DB, "ALTER TABLE mall.audit OWNER TO mall_jobs");

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains(&format!(
            "table owner changed: mall.audit: expected {baseline}, found mall_jobs"
        )),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_owner_acl_is_revoked() {
    let baseline = expected_baseline_owner();
    let cluster = Cluster::start("owner-acl-revoke");
    cluster.migrate_baseline();
    cluster.psql(
        DB,
        "DO $$ BEGIN EXECUTE format('REVOKE SELECT ON mall.audit FROM %I', current_user); END $$",
    );

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains(&format!(
            "missing table grant: mall.audit SELECT to {baseline}"
        )),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_owner_acl_gains_grant_option() {
    let cluster = Cluster::start("owner-acl-grant-option");
    cluster.migrate_baseline();
    let owner = cluster.owner();
    cluster.psql(
        DB,
        "DO $$ BEGIN EXECUTE format('GRANT SELECT ON mall.audit TO %I WITH GRANT OPTION', current_user); END $$",
    );

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains(&format!(
            "unexpected table grant: mall.audit SELECT to {owner} WITH GRANT OPTION"
        )),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_role_membership_is_added() {
    let cluster = Cluster::start("role-membership");
    cluster.migrate_baseline();
    cluster.psql(DB, "GRANT mall_admin TO mall_buyer");

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("unexpected role membership: mall_admin -> mall_buyer"),
        "stderr: {stderr}"
    );
    assert!(stderr.contains("admin_option=false"), "stderr: {stderr}");
}

#[test]
fn verify_reports_mismatch_when_app_role_memberships_drift() {
    let cluster = Cluster::start("app-role-memberships");
    cluster.migrate_baseline();

    let baseline = cluster.mall(&["verify"]);
    assert_eq!(
        baseline.status.code(),
        Some(0),
        "stderr: {}",
        stderr_of(&baseline)
    );

    // 缺一条：计数与 missing 同时报出。
    cluster.psql(DB, "REVOKE mall_jobs FROM mall_app");
    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("role membership count: expected 7, found 6"),
        "stderr: {stderr}"
    );
    assert!(
        stderr.contains("missing role membership: mall_jobs -> mall_app"),
        "stderr: {stderr}"
    );
    cluster.psql(
        DB,
        "GRANT mall_jobs TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE",
    );

    // 选项篡改：inherit_option / set_option / admin_option 任一变化都必须报错。
    for grant in [
        "GRANT mall_jobs TO mall_app WITH ADMIN FALSE, INHERIT TRUE, SET TRUE",
        "GRANT mall_jobs TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET FALSE",
        "GRANT mall_jobs TO mall_app WITH ADMIN TRUE, INHERIT FALSE, SET TRUE",
    ] {
        cluster.psql(DB, grant);
        let out = cluster.mall(&["verify"]);
        assert_eq!(
            out.status.code(),
            Some(3),
            "{grant} 必须被拒绝: {}",
            stderr_of(&out)
        );
        let stderr = stderr_of(&out);
        assert!(
            stderr.contains("missing role membership: mall_jobs -> mall_app"),
            "stderr: {stderr}"
        );
        assert!(
            stderr.contains("unexpected role membership: mall_jobs -> mall_app"),
            "stderr: {stderr}"
        );
    }
    cluster.psql(
        DB,
        "GRANT mall_jobs TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE",
    );

    // 多一条（业务角色之间）：计数与 unexpected 同时报出。
    cluster.psql(DB, "GRANT mall_supplier TO mall_buyer");
    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("role membership count: expected 7, found 8"),
        "stderr: {stderr}"
    );
    assert!(
        stderr.contains("unexpected role membership: mall_supplier -> mall_buyer"),
        "stderr: {stderr}"
    );
    cluster.psql(DB, "REVOKE mall_supplier FROM mall_buyer");

    let restored = cluster.mall(&["verify"]);
    assert_eq!(
        restored.status.code(),
        Some(0),
        "stderr: {}",
        stderr_of(&restored)
    );
}

#[test]
fn verify_reports_mismatch_when_index_is_dropped() {
    let cluster = Cluster::start("index-drop");
    cluster.migrate_baseline();
    cluster.psql(DB, "DROP INDEX mall.audit_time");

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("missing index: mall.audit.audit_time"),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_function_is_renamed() {
    let cluster = Cluster::start("function-rename");
    cluster.migrate_baseline();
    cluster.psql(
        DB,
        "ALTER FUNCTION mall.validate_journal() RENAME TO validate_journal_renamed",
    );

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("missing function: mall.validate_journal()"),
        "stderr: {stderr}"
    );
    assert!(
        stderr.contains("unexpected function: mall.validate_journal_renamed()"),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_default_privileges_are_altered() {
    let cluster = Cluster::start("default-acl");
    cluster.migrate_baseline();
    cluster.psql(
        DB,
        "ALTER DEFAULT PRIVILEGES IN SCHEMA mall GRANT SELECT ON TABLES TO mall_buyer",
    );

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("unexpected default ACL: role="),
        "stderr: {stderr}"
    );
    assert!(
        stderr.contains("namespace=mall objtype=r entries=mall_buyer:SELECT:false"),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_role_becomes_noinherit() {
    let cluster = Cluster::start("noinherit");
    cluster.migrate_baseline();
    cluster.psql(DB, "ALTER ROLE mall_buyer NOINHERIT");

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("role mall_buyer attributes changed: inherit: expected true, found false"),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_passes_without_false_diffs_when_database_search_path_is_polluted() {
    let cluster = Cluster::start("search-path");
    cluster.migrate_baseline();
    cluster.psql(
        DB,
        "ALTER DATABASE mall_verify_test SET search_path = mall, public",
    );
    assert_eq!(
        cluster.scalar("SELECT current_setting('search_path')"),
        "mall, public"
    );

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(0), "stderr: {}", stderr_of(&out));
    let stdout = stdout_of(&out);
    assert!(
        stdout.contains("OK (70 tables, 571 columns, 451 constraints, 135 policies"),
        "stdout: {stdout}"
    );
}

#[test]
fn verify_passes_when_tables_are_owned_by_current_migration_executor_alias() {
    let cluster = Cluster::start("owner-alias");
    cluster.psql("postgres", "CREATE ROLE ci_runner SUPERUSER LOGIN");
    let migrate = cluster.mall_as("ci_runner", &["migrate"]);
    assert_eq!(
        migrate.status.code(),
        Some(0),
        "stderr: {}",
        stderr_of(&migrate)
    );
    assert_eq!(
        cluster.scalar(
            "SELECT tableowner FROM pg_tables WHERE schemaname='mall' AND tablename='audit'"
        ),
        "ci_runner"
    );

    let out = cluster.mall_as("ci_runner", &["verify"]);
    assert_eq!(out.status.code(), Some(0), "stderr: {}", stderr_of(&out));
    assert!(
        stdout_of(&out).contains("OK (70 tables, 571 columns"),
        "stdout: {}",
        stdout_of(&out)
    );
}

#[test]
fn verify_reports_mismatch_when_single_table_owner_becomes_verify_user() {
    let baseline_owner = expected_baseline_owner();
    let cluster = Cluster::start("n1-table-owner");
    cluster.psql("postgres", "CREATE ROLE verifier SUPERUSER LOGIN");
    // 以基线属主角色迁移，隔离“单对象属主改为 verify 用户”的差异，避免跨环境属主差异淹没断言。
    cluster.migrate_baseline_as(&baseline_owner);
    // verify 用户 ≠ 基线属主（N-3 第三形态）先通过。
    let baseline = cluster.mall_as("verifier", &["verify"]);
    assert_eq!(
        baseline.status.code(),
        Some(0),
        "stderr: {}",
        stderr_of(&baseline)
    );

    cluster.psql(DB, "ALTER TABLE mall.audit OWNER TO verifier");
    let out = cluster.mall_as("verifier", &["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains(&format!(
            "table owner changed: mall.audit: expected {baseline_owner}, found verifier"
        )),
        "stderr: {stderr}"
    );
    assert!(
        stderr.contains(&format!(
            "missing table grant: mall.audit SELECT to {baseline_owner}"
        )),
        "stderr: {stderr}"
    );
    assert!(
        stderr.contains("unexpected table grant: mall.audit SELECT to verifier"),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_single_function_owner_becomes_verify_user() {
    let baseline_owner = expected_baseline_owner();
    let cluster = Cluster::start("n1-function-owner");
    cluster.psql("postgres", "CREATE ROLE verifier SUPERUSER LOGIN");
    cluster.migrate_baseline_as(&baseline_owner);
    cluster.psql(
        DB,
        "ALTER FUNCTION mall.actor(scope text) OWNER TO verifier",
    );

    let out = cluster.mall_as("verifier", &["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains(&format!(
            "function owner changed: mall.actor(scope text): expected {baseline_owner}, found verifier"
        )),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_schema_owner_becomes_verify_user() {
    let baseline_owner = expected_baseline_owner();
    let cluster = Cluster::start("n1-schema-owner");
    cluster.psql("postgres", "CREATE ROLE verifier SUPERUSER LOGIN");
    cluster.migrate_baseline_as(&baseline_owner);
    cluster.psql(DB, "ALTER SCHEMA mall OWNER TO verifier");

    let out = cluster.mall_as("verifier", &["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains(&format!(
            "schema owner changed: mall: expected {baseline_owner}, found verifier"
        )),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_count_neutral_owner_grant_swap_to_verify_user() {
    let baseline_owner = expected_baseline_owner();
    let cluster = Cluster::start("n1-count-neutral");
    cluster.psql("postgres", "CREATE ROLE verifier SUPERUSER LOGIN");
    cluster.migrate_baseline();
    let owner = cluster.owner();
    let baseline = cluster.mall_as("verifier", &["verify"]);
    assert_eq!(
        baseline.status.code(),
        Some(0),
        "stderr: {}",
        stderr_of(&baseline)
    );

    cluster.psql(
        DB,
        &format!(
            "REVOKE SELECT ON mall.audit FROM \"{owner}\"; GRANT SELECT ON mall.audit TO verifier;"
        ),
    );
    // 确认表级授权总数仍为 851（计数中性），只能靠逐条 ACL 精确比对检出。
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_class c \
             JOIN pg_namespace n ON n.oid = c.relnamespace \
             CROSS JOIN LATERAL aclexplode(c.relacl) a \
             WHERE n.nspname = 'mall' AND c.relkind = 'r'"
        ),
        "851"
    );

    let out = cluster.mall_as("verifier", &["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains(&format!(
            "missing table grant: mall.audit SELECT to {baseline_owner}"
        )),
        "stderr: {stderr}"
    );
    assert!(
        stderr.contains("unexpected table grant: mall.audit SELECT to verifier"),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_new_superuser_role_is_created() {
    let cluster = Cluster::start("n2-new-superuser");
    cluster.migrate_baseline();
    cluster.psql(DB, "CREATE ROLE zz_shadow LOGIN SUPERUSER");

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("unexpected role: zz_shadow"),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_pg_read_all_data_is_granted_to_mall_role() {
    let cluster = Cluster::start("n2-read-all-data");
    cluster.migrate_baseline();
    cluster.psql(DB, "GRANT pg_read_all_data TO mall_buyer");

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("unexpected role membership: pg_read_all_data -> mall_buyer"),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_reports_mismatch_when_pg_monitor_is_granted_to_mall_role() {
    let cluster = Cluster::start("n2-pg-monitor");
    cluster.migrate_baseline();
    cluster.psql(DB, "GRANT pg_monitor TO mall_buyer");

    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    let stderr = stderr_of(&out);
    assert!(
        stderr.contains("unexpected role membership: pg_monitor -> mall_buyer"),
        "stderr: {stderr}"
    );
}

#[test]
fn verify_passes_for_low_privilege_createrole_executor_and_keeps_memberships_strict() {
    let cluster = Cluster::start("n3-lowpriv");
    cluster.psql(
        "postgres",
        "CREATE ROLE lowpriv LOGIN CREATEROLE; \
         GRANT CREATE, CONNECT ON DATABASE mall_verify_test TO lowpriv;",
    );
    let migrate = cluster.mall_as("lowpriv", &["migrate"]);
    assert_eq!(
        migrate.status.code(),
        Some(0),
        "stderr: {}",
        stderr_of(&migrate)
    );
    assert_eq!(
        cluster.scalar(
            "SELECT tableowner FROM pg_tables WHERE schemaname='mall' AND tablename='audit'"
        ),
        "lowpriv"
    );
    assert_eq!(
        cluster.scalar(
            "SELECT count(*) FROM pg_auth_members am \
             JOIN pg_roles gr ON gr.oid=am.roleid JOIN pg_roles mr ON mr.oid=am.member \
             WHERE gr.rolname LIKE 'mall\\_%' AND mr.rolname='lowpriv'"
        ),
        "8",
        "0001 的 7 个业务角色 + 0002 的 mall_app 各产生一条自动成员关系"
    );

    // 低权限执行者（owner=执行者）+ 测试超级用户 verify：允许恰好 8 条自动成员关系。
    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(0), "stderr: {}", stderr_of(&out));
    let stdout = stdout_of(&out);
    assert!(
        stdout.contains("OK (70 tables, 571 columns"),
        "stdout: {stdout}"
    );
    assert!(stdout.contains("9 roles"), "stdout: {stdout}");
    assert!(stdout.contains("7 role memberships"), "stdout: {stdout}");

    // B.3/B2B-Verify.sql 要求测试超级用户：低权限同用户执行 verify 在脚本 RLS 处失败（exit 1）。
    let same_user = cluster.mall_as("lowpriv", &["verify"]);
    assert_eq!(
        same_user.status.code(),
        Some(1),
        "stderr: {}",
        stderr_of(&same_user)
    );
    assert!(
        stderr_of(&same_user).contains("B2B-Verify.sql script failed"),
        "stderr: {}",
        stderr_of(&same_user)
    );

    // 额外成员关系一律严格报错。
    cluster.psql(DB, "GRANT mall_admin TO mall_buyer");
    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    assert!(
        stderr_of(&out).contains("unexpected role membership: mall_admin -> mall_buyer"),
        "stderr: {}",
        stderr_of(&out)
    );
    cluster.psql(DB, "REVOKE mall_admin FROM mall_buyer");

    // 自动 8 条缺一条：不满足“恰好 8 条完整自动形态”，严格报错。
    let grantor = cluster.scalar(
        "SELECT gr.rolname FROM pg_auth_members am \
         JOIN pg_roles gr ON gr.oid = am.grantor \
         JOIN pg_roles rr ON rr.oid = am.roleid \
         JOIN pg_roles mr ON mr.oid = am.member \
         WHERE rr.rolname = 'mall_jobs' AND mr.rolname = 'lowpriv'",
    );
    assert!(
        !grantor.is_empty(),
        "missing mall_jobs -> lowpriv membership"
    );
    // 0002 起 lowpriv 已用 mall_jobs 的 admin option 授予 mall_app，撤销自动成员关系必须 CASCADE。
    cluster.psql(
        DB,
        &format!("REVOKE mall_jobs FROM lowpriv GRANTED BY \"{grantor}\" CASCADE"),
    );
    let out = cluster.mall(&["verify"]);
    assert_eq!(out.status.code(), Some(3), "stderr: {}", stderr_of(&out));
    assert!(
        stderr_of(&out).contains("unexpected role membership: "),
        "stderr: {}",
        stderr_of(&out)
    );
}

#[test]
fn verify_exit_codes_are_distinct_and_config_errors_use_two() {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_mall"));
    cmd.args(["verify"]);
    for key in ["PGHOST", "PGPORT", "PGUSER", "PGDATABASE", "PGPASSWORD"] {
        cmd.env_remove(key);
    }
    let out = cmd.output().expect("run verify without target");
    assert_eq!(out.status.code(), Some(2));
    assert!(
        stderr_of(&out).contains("PGHOST"),
        "stderr: {}",
        stderr_of(&out)
    );

    let out = Command::new(env!("CARGO_BIN_EXE_mall"))
        .args(["verify"])
        .env("PGHOST", "127.0.0.1")
        .env("PGPORT", "5432")
        .env("PGUSER", "mall")
        .env("PGDATABASE", "mall")
        .env_remove("PGPASSWORD")
        .output()
        .expect("run verify over tcp");
    assert_eq!(out.status.code(), Some(2));
    let stderr = stderr_of(&out);
    assert!(stderr.contains("refusing"), "stderr: {stderr}");
    assert!(stderr.contains("Unix socket"), "stderr: {stderr}");
}
