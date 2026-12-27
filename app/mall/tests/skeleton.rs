mod common;

use std::time::Duration;

use common::{clean_command, TestServer, ADMIN_HOST, BUYER_HOST, SUPPLIER_HOST};

fn base_env() -> Vec<(&'static str, &'static str)> {
    vec![
        ("MALL_ENV", "test"),
        ("MALL_LOG_FORMAT", "json"),
        ("MALL_BIND_ADDR", "127.0.0.1:0"),
        ("MALL_BUYER_HOST", BUYER_HOST),
        ("MALL_SUPPLIER_HOST", SUPPLIER_HOST),
        ("MALL_ADMIN_HOST", ADMIN_HOST),
        ("MALL_DRAIN_TIMEOUT_SECS", "2"),
    ]
}

fn run_with_env(
    args: &[&str],
    envs: &[(&'static str, &'static str)],
    skip: &[&str],
) -> std::process::Output {
    let mut cmd = clean_command(args);
    for (key, value) in envs {
        if !skip.contains(key) {
            cmd.env(key, value);
        }
    }
    cmd.output().expect("run mall binary")
}

#[test]
fn config_missing_key_fails_and_names_missing_key() {
    let out = run_with_env(&["serve"], &base_env(), &["MALL_BIND_ADDR"]);
    assert_eq!(
        out.status.code(),
        Some(2),
        "stderr: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(stderr.contains("MALL_BIND_ADDR"), "stderr: {stderr}");
    assert!(stderr.contains("missing"), "stderr: {stderr}");

    let out = run_with_env(&["serve"], &base_env(), &["MALL_ADMIN_HOST"]);
    assert_eq!(out.status.code(), Some(2));
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(stderr.contains("MALL_ADMIN_HOST"), "stderr: {stderr}");
}

#[test]
fn config_invalid_value_fails_without_echoing_value() {
    let mut envs = base_env();
    envs.push(("MALL_DRAIN_TIMEOUT_SECS", "secret-not-a-number"));
    let out = run_with_env(&["serve"], &envs, &[]);
    assert_eq!(out.status.code(), Some(2));
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(
        stderr.contains("MALL_DRAIN_TIMEOUT_SECS"),
        "stderr: {stderr}"
    );
    assert!(
        !stderr.contains("secret-not-a-number"),
        "value leaked: {stderr}"
    );

    let mut envs = base_env();
    envs.push(("MALL_BUYER_HOST", "https://buyer.test/path"));
    let out = run_with_env(&["serve"], &envs, &[]);
    assert_eq!(out.status.code(), Some(2));
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(stderr.contains("MALL_BUYER_HOST"), "stderr: {stderr}");
    assert!(
        !stderr.contains("https://buyer.test/path"),
        "value leaked: {stderr}"
    );

    let mut envs = base_env();
    envs.push(("MALL_SUPPLIER_HOST", BUYER_HOST));
    let out = run_with_env(&["serve"], &envs, &[]);
    assert_eq!(out.status.code(), Some(2));
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(stderr.contains("MALL_SUPPLIER_HOST"), "stderr: {stderr}");
}

#[test]
fn live_and_ready_respond_without_host_restriction() {
    let server = TestServer::start(&[]);
    let live = server.get("/live", "probe.internal");
    assert_eq!(live.status, 200);
    assert_eq!(live.json()["status"], "live");
    assert!(live
        .header("content-type")
        .is_some_and(|v| v.starts_with("application/json")));
    assert!(live.header("x-request-id").is_some());

    let ready = server.get("/ready", "probe.internal");
    assert_eq!(ready.status, 200);
    assert_eq!(ready.json()["status"], "ready");
    assert!(ready.header("x-request-id").is_some());
}

#[test]
fn three_hosts_are_isolated_and_unknown_host_is_rejected() {
    let server = TestServer::start(&[]);

    let buyer = server.get("/api/v1/buyer/skeleton", BUYER_HOST);
    assert_eq!(buyer.status, 501);
    assert_eq!(buyer.json()["code"], "not_implemented");
    assert_eq!(buyer.header("x-mall-domain"), Some("buyer"));

    let cross = server.get("/api/v1/supplier/skeleton", BUYER_HOST);
    assert_eq!(cross.status, 404);
    assert_eq!(cross.json()["code"], "not_found");

    let supplier = server.get("/api/v1/supplier/skeleton", SUPPLIER_HOST);
    assert_eq!(supplier.status, 501);
    assert_eq!(supplier.header("x-mall-domain"), Some("supplier"));

    let cross = server.get("/api/v1/buyer/skeleton", SUPPLIER_HOST);
    assert_eq!(cross.status, 404);

    let admin = server.get("/api/v1/admin/skeleton", ADMIN_HOST);
    assert_eq!(admin.status, 501);
    assert_eq!(admin.header("x-mall-domain"), Some("admin"));

    let cross = server.get("/api/v1/supplier/skeleton", ADMIN_HOST);
    assert_eq!(cross.status, 404);

    let unknown_api = server.get("/api/v1/does-not-exist", ADMIN_HOST);
    assert_eq!(unknown_api.status, 404);
    assert_eq!(unknown_api.json()["code"], "not_found");

    let unknown_host = server.get("/api/v1/buyer/skeleton", "evil.test");
    assert_eq!(unknown_host.status, 404);
    assert_eq!(unknown_host.json()["code"], "unknown_host");

    let host_with_port = server.get("/api/v1/buyer/skeleton", "buyer.test:8443");
    assert_eq!(host_with_port.status, 501);
    assert_eq!(host_with_port.header("x-mall-domain"), Some("buyer"));
}

#[test]
fn duplicate_host_headers_are_rejected_with_400() {
    let server = TestServer::start(&[]);

    // 不同值重复：首值 supplier.test、次值 buyer.test，不得进入任一业务域
    let resp = server.request(
        "GET",
        "/api/v1/buyer/skeleton",
        Some(SUPPLIER_HOST),
        &[("Host", BUYER_HOST), ("X-Request-Id", "req-dup-host-0001")],
    );
    assert_eq!(resp.status, 400);
    assert_eq!(resp.json()["code"], "invalid_host");
    assert_eq!(resp.header("x-request-id"), Some("req-dup-host-0001"));
    assert_eq!(resp.json()["request_id"], "req-dup-host-0001");
    assert_eq!(resp.header("x-mall-domain"), None);

    // 反向顺序：buyer.test 后接 evil.test
    let resp = server.request(
        "GET",
        "/api/v1/buyer/skeleton",
        Some(BUYER_HOST),
        &[("Host", "evil.test")],
    );
    assert_eq!(resp.status, 400);
    assert_eq!(resp.json()["code"], "invalid_host");
    assert_eq!(resp.header("x-mall-domain"), None);

    // 同值重复
    let resp = server.request(
        "GET",
        "/api/v1/buyer/skeleton",
        Some(BUYER_HOST),
        &[("Host", BUYER_HOST)],
    );
    assert_eq!(resp.status, 400);
    assert_eq!(resp.json()["code"], "invalid_host");

    // 带端口重复（同值与不同值）
    for (first, second) in [
        ("buyer.test:8443", "buyer.test:8443"),
        ("supplier.test:8443", "buyer.test:8443"),
    ] {
        let resp = server.request(
            "GET",
            "/api/v1/buyer/skeleton",
            Some(first),
            &[("Host", second)],
        );
        assert_eq!(resp.status, 400, "first={first}, second={second}");
        assert_eq!(resp.json()["code"], "invalid_host");
    }

    // 健康检查同样拒绝重复 Host
    let resp = server.request("GET", "/live", Some(BUYER_HOST), &[("Host", BUYER_HOST)]);
    assert_eq!(resp.status, 400);
    assert_eq!(resp.json()["code"], "invalid_host");
    let resp = server.request("GET", "/ready", Some(BUYER_HOST), &[("Host", BUYER_HOST)]);
    assert_eq!(resp.status, 400);
    assert_eq!(resp.json()["code"], "invalid_host");

    // 与 X-Forwarded-Host 组合：重复 Host 仍 400；单 Host 时 X-Forwarded-Host 不影响判定
    let resp = server.request(
        "GET",
        "/api/v1/buyer/skeleton",
        Some(SUPPLIER_HOST),
        &[("Host", BUYER_HOST), ("X-Forwarded-Host", BUYER_HOST)],
    );
    assert_eq!(resp.status, 400);
    assert_eq!(resp.json()["code"], "invalid_host");

    let resp = server.request(
        "GET",
        "/api/v1/buyer/skeleton",
        Some(BUYER_HOST),
        &[("X-Forwarded-Host", SUPPLIER_HOST)],
    );
    assert_eq!(resp.status, 501);
    assert_eq!(resp.header("x-mall-domain"), Some("buyer"));

    let resp = server.request(
        "GET",
        "/api/v1/buyer/skeleton",
        Some("evil.test"),
        &[("X-Forwarded-Host", BUYER_HOST)],
    );
    assert_eq!(resp.status, 404);
    assert_eq!(resp.json()["code"], "unknown_host");
}

#[test]
fn request_id_is_echoed_and_propagated_to_problem_body() {
    let server = TestServer::start(&[]);

    let rid = "req-12345678-abc";
    let resp = server.get("/api/v1/buyer/skeleton", BUYER_HOST);
    assert_ne!(resp.header("x-request-id"), Some(rid));

    let resp = server.request(
        "GET",
        "/api/v1/buyer/skeleton",
        Some(BUYER_HOST),
        &[("X-Request-Id", rid)],
    );
    assert_eq!(resp.status, 501);
    assert_eq!(resp.header("x-request-id"), Some(rid));
    assert_eq!(resp.json()["request_id"], rid);

    let resp = server.request(
        "GET",
        "/api/v1/missing",
        Some(ADMIN_HOST),
        &[("X-Request-Id", rid)],
    );
    assert_eq!(resp.status, 404);
    assert_eq!(resp.header("x-request-id"), Some(rid));
    assert_eq!(resp.json()["request_id"], rid);

    let resp = server.request(
        "GET",
        "/api/v1/missing",
        Some(ADMIN_HOST),
        &[("X-Request-Id", "bad")],
    );
    assert_eq!(resp.status, 404);
    let generated = resp.header("x-request-id").expect("generated request id");
    assert_ne!(generated, "bad");
    assert!(generated.len() >= 8);
    assert_eq!(resp.json()["request_id"], generated);
}

#[test]
fn callback_route_is_mounted_in_same_process() {
    let server = TestServer::start(&[]);

    let resp = server.request(
        "POST",
        "/api/v1/callbacks/test-channel",
        Some(ADMIN_HOST),
        &[],
    );
    assert_eq!(resp.status, 501);
    assert_eq!(resp.json()["code"], "not_implemented");
    assert_eq!(resp.header("x-mall-domain"), Some("admin"));

    let resp = server.request(
        "POST",
        "/api/v1/callbacks/test-channel",
        Some(BUYER_HOST),
        &[],
    );
    assert_eq!(resp.status, 501);

    let resp = server.request(
        "POST",
        "/api/v1/callbacks/test-channel",
        Some("evil.test"),
        &[],
    );
    assert_eq!(resp.status, 404);
    assert_eq!(resp.json()["code"], "unknown_host");

    let resp = server.get("/api/v1/callbacks/test-channel", ADMIN_HOST);
    assert_eq!(resp.status, 405);
}

#[test]
fn sigterm_drains_and_exits_cleanly() {
    let mut server = TestServer::start(&[]);
    let ready = server.get("/ready", "probe.internal");
    assert_eq!(ready.status, 200);

    server.send_sigterm();
    let status = server.wait_exit(Duration::from_secs(5));
    assert!(status.success(), "exit status: {status:?}");

    let logs = server.logs().join("\n");
    assert!(logs.contains("shutdown signal received"), "logs: {logs}");
    assert!(logs.contains("mall stopped"), "logs: {logs}");
    assert!(logs.contains("request completed"), "logs: {logs}");
}

#[test]
fn cli_help_and_subcommand_errors_are_explicit() {
    let out = clean_command(&["--help"]).output().expect("run --help");
    assert_eq!(out.status.code(), Some(0));
    let stdout = String::from_utf8_lossy(&out.stdout);
    assert!(stdout.contains("serve"), "stdout: {stdout}");
    assert!(stdout.contains("migrate"), "stdout: {stdout}");
    assert!(stdout.contains("verify"), "stdout: {stdout}");

    // I0-04 起 verify 已实现：未显式指定目标库时必须明确失败（配置错误退出码 2）。
    let mut cmd = clean_command(&["verify"]);
    for key in ["PGHOST", "PGPORT", "PGUSER", "PGDATABASE", "PGPASSWORD"] {
        cmd.env_remove(key);
    }
    let out = cmd.output().expect("run verify");
    assert_eq!(out.status.code(), Some(2));
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(stderr.contains("PGHOST"), "stderr: {stderr}");

    // I0-02 起 migrate 已实现：未显式指定目标库时必须明确失败，不触碰任何数据库。
    let mut cmd = clean_command(&["migrate"]);
    for key in ["PGHOST", "PGPORT", "PGUSER", "PGDATABASE", "PGPASSWORD"] {
        cmd.env_remove(key);
    }
    let out = cmd.output().expect("run migrate");
    assert_eq!(out.status.code(), Some(2));
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(stderr.contains("PGHOST"), "stderr: {stderr}");

    let out = clean_command(&["bogus"]).output().expect("run bogus");
    assert_eq!(out.status.code(), Some(2));
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(stderr.contains("usage"), "stderr: {stderr}");
}
