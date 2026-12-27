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
        let migrations = repo_root().join("db/migrations");
        Command::new(env!("CARGO_BIN_EXE_mall"))
            .args(args)
            .env("PGHOST", &self.dir)
            .env("PGPORT", PORT.to_string())
            .env("PGUSER", &self.user)
            .env("PGDATABASE", DB)
            .env("MALL_MIGRATIONS_DIR", migrations)
            .env_remove("PGPASSWORD")
            .current_dir(repo_root())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output()
            .expect("run mall")
    }

    fn migrate_baseline(&self) {
        let out = self.mall(&["migrate"]);
        assert_eq!(
            out.status.code(),
            Some(0),
            "migrate failed: {}",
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
            "OK (70 tables, 571 columns, 451 constraints, 135 policies, 7 roles, \
             70 RLS enabled+forced, 291 table grants, 14 column grants)"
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
