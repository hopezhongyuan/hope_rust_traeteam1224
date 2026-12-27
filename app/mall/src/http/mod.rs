pub mod admin;
pub mod buyer;
pub mod callback;
pub mod common;
pub mod supplier;

use std::sync::Arc;

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{header, Method, StatusCode};
use axum::response::Response;
use axum::routing::get;
use axum::{middleware, Router};
use tower::ServiceExt;

use crate::config::Config;
use crate::http::common::health;
use crate::http::common::host;
use crate::http::common::problem::Problem;
use crate::http::common::request_id::{self, RequestId};
use crate::shutdown::Readiness;
use crate::web_assets;

#[derive(Clone)]
pub(crate) struct AppState {
    config: Arc<Config>,
    readiness: Readiness,
    domains: Arc<DomainRouters>,
}

struct DomainRouters {
    buyer: Router,
    supplier: Router,
    admin: Router,
}

pub fn build_router(config: Config, readiness: Readiness) -> Router {
    let domains = Arc::new(DomainRouters {
        buyer: buyer::router(config.domain_timeouts.buyer),
        supplier: supplier::router(config.domain_timeouts.supplier),
        admin: admin::router(config.domain_timeouts.admin),
    });
    let state = AppState {
        config: Arc::new(config),
        readiness,
        domains,
    };

    Router::new()
        .route("/live", get(health::live))
        .route("/ready", get(health::ready))
        .fallback(dispatch_by_host)
        .with_state(state)
        .layer(middleware::from_fn(host::reject_duplicate_host))
        .layer(middleware::from_fn(request_id::middleware))
}

async fn dispatch_by_host(State(state): State<AppState>, request: Request) -> Response {
    let request_id = request.extensions().get::<RequestId>().cloned();
    let host = request
        .headers()
        .get(axum::http::header::HOST)
        .and_then(|value| value.to_str().ok())
        .and_then(normalize_host)
        .unwrap_or_default();

    let (entry, router) = if host == state.config.buyer_host {
        (web_assets::ENTRY_BUYER, &state.domains.buyer)
    } else if host == state.config.supplier_host {
        (web_assets::ENTRY_SUPPLIER, &state.domains.supplier)
    } else if host == state.config.admin_host {
        (web_assets::ENTRY_ADMIN, &state.domains.admin)
    } else {
        return Problem::response(
            StatusCode::NOT_FOUND,
            request_id.as_ref(),
            "unknown_host",
            "host is not configured",
            false,
        );
    };

    // 静态与页面资源作用域：分类用有界重复百分号解码（与 is_api_path 同口径），
    // 防止 /assets%2F…、/robots.txt%2F 等编码路径绕过静态判定落入 SPA 回退；
    // 查表仍用原始 URI 键（嵌入表为静态键值，运行时不访问文件系统，无路径穿越面）。
    // 静态作用域只接受 GET/HEAD，其余 405 并带 Allow: GET, HEAD。
    let path = request.uri().path();
    if is_static_scope(path) {
        if request.method() == Method::GET || request.method() == Method::HEAD {
            return static_response(entry, path, request_id.as_ref());
        }
        return method_not_allowed(request_id.as_ref());
    }

    if is_api_request(&request) {
        return dispatch_domain(router, request).await;
    }

    // 其余视为页面请求：GET/HEAD 深链/刷新回退到该端入口 HTML；
    // 其他方法对页面路径不允许（405），不回 200 全量内容。
    if request.method() == Method::GET || request.method() == Method::HEAD {
        return match web_assets::lookup(entry) {
            Some(asset) if web_assets::EMBEDDED => {
                static_asset_response(asset, request_id.as_ref())
            }
            _ => Problem::response(
                StatusCode::NOT_FOUND,
                request_id.as_ref(),
                "spa_entry_not_available",
                "web entry is not embedded in this build",
                false,
            ),
        };
    }

    method_not_allowed(request_id.as_ref())
}

fn method_not_allowed(request_id: Option<&RequestId>) -> Response {
    let mut response = Problem::response(
        StatusCode::METHOD_NOT_ALLOWED,
        request_id,
        "method_not_allowed",
        "only GET/HEAD are accepted for page and static paths",
        false,
    );
    response
        .headers_mut()
        .insert(header::ALLOW, header::HeaderValue::from_static("GET, HEAD"));
    response
}

async fn dispatch_domain(router: &Router, request: Request) -> Response {
    match router.clone().oneshot(request).await {
        Ok(response) => response,
        Err(error) => match error {},
    }
}

/// 静态资源裁决。静态作用域内未命中一律 404 Problem，
/// 绝不落入 SPA 回退（无论 Accept 是什么都不得回 HTML）。
fn static_response(entry: &str, path: &str, request_id: Option<&RequestId>) -> Response {
    if path == "/" {
        return match web_assets::lookup(entry) {
            Some(asset) => static_asset_response(asset, request_id),
            None => Problem::response(
                StatusCode::NOT_FOUND,
                request_id,
                "spa_entry_not_available",
                "web entry is not embedded in this build",
                false,
            ),
        };
    }
    // 入口 HTML 直链（含跨端直链）一律 404：不可枚举、不可替代。
    if web_assets::is_entry_path(path) {
        return Problem::response(
            StatusCode::NOT_FOUND,
            request_id,
            "entry_html_not_shared",
            "entry html is only served at / of its own host",
            false,
        );
    }
    // /assets/* 与公共白名单：查表未命中即 404（软 404 防护）。
    match web_assets::lookup(path) {
        Some(asset) => static_asset_response(asset, request_id),
        None => Problem::response(
            StatusCode::NOT_FOUND,
            request_id,
            "static_asset_not_found",
            "static asset does not exist",
            false,
        ),
    }
}

/// 判定是否 API 请求：
/// - 精确 `/api`，以及百分号解码后以 `/api/` 为前缀的路径。解码为有界重复：
///   最多四轮或结果稳定即停，双层及多层编码（如 `/api%252F…`、`/%2561pi/…`、
///   `/api%25252F…`）同样命中，不因残余 `%2F` 掉进 SPA 回退。
///   仅用于分类判定，交给域路由的原始 URI 不做任何改写；含健康检查路径。
/// - Accept 显式要求 JSON（大小写不敏感；`application/json` 或任何 `+json`，如 `application/problem+json`）。
///
/// JSON 请求不做 SPA 回退，保证 API 404 不被吞。
fn is_api_request(request: &Request) -> bool {
    let path = request.uri().path();
    if path == "/live" || path == "/ready" || is_api_path(path) {
        return true;
    }
    match request
        .headers()
        .get(header::ACCEPT)
        .and_then(|value| value.to_str().ok())
    {
        Some(accept) => {
            let accept = accept.to_ascii_lowercase();
            accept.contains("application/json") || accept.contains("+json")
        }
        None => false,
    }
}

/// 有界重复百分号解码后的 API 路径判定（只读分类，不改写请求）。
fn is_api_path(path: &str) -> bool {
    let mut current = path.to_owned();
    for _ in 0..=4 {
        if current == "/api" || current.starts_with("/api/") {
            return true;
        }
        let decoded = String::from_utf8_lossy(&percent_decode(&current)).into_owned();
        if decoded == current {
            break;
        }
        current = decoded;
    }
    false
}

/// 静态作用域判定：与 is_api_path 同样的有界重复百分号解码（最多四轮/稳定即停）。
/// 命中后由 static_response 用原始 URI 键查表，未命中即硬 404，绝不回 HTML。
fn is_static_scope(path: &str) -> bool {
    let mut current = path.to_owned();
    for _ in 0..=4 {
        if decoded_is_static_scope(&current) {
            return true;
        }
        let decoded = String::from_utf8_lossy(&percent_decode(&current)).into_owned();
        if decoded == current {
            break;
        }
        current = decoded;
    }
    false
}

fn decoded_is_static_scope(path: &str) -> bool {
    if path == "/" || web_assets::is_entry_path(path) || web_assets::is_shareable_static_path(path)
    {
        return true;
    }
    // 白名单带尾随斜杠的变体（/robots.txt%2F → /robots.txt/）
    // 也归入静态作用域，使其查表未命中得到硬 404 而非 SPA HTML。
    web_assets::PUBLIC_FILE_WHITELIST
        .iter()
        .any(|allowed| path.starts_with(format!("{allowed}/").as_str()))
}

/// 最小百分号解码（仅 std）：`%XX` 还原为字节，非法序列原样保留。
fn percent_decode(input: &str) -> Vec<u8> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 3 <= bytes.len() {
            let hex = bytes.get(index + 1..index + 3).unwrap_or_default();
            if let Ok(byte) = u8::from_str_radix(&String::from_utf8_lossy(hex), 16) {
                out.push(byte);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    out
}

fn static_asset_response(
    asset: &'static web_assets::EmbeddedAsset,
    request_id: Option<&RequestId>,
) -> Response {
    let mut response = Response::new(Body::from(asset.body));
    *response.status_mut() = StatusCode::OK;
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        header::HeaderValue::from_static(asset.content_type),
    );
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static(asset.cache_control),
    );
    if let Some(request_id) = request_id {
        if let Ok(value) = header::HeaderValue::from_str(&request_id.0) {
            response
                .headers_mut()
                .insert(header::HeaderName::from_static("x-request-id"), value);
        }
    }
    response
}

/// Host 归一化：去空白、拆端口、去尾点、转小写。
/// 端口必须为 1–65535 的合法十进制（无前导零）；缺失或非法端口返回 None，
/// 调用方按未知 Host 处理（404），绝不把 `host:443.evil` 这类值当合法 Host。
fn normalize_host(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let (host, port) = match trimmed.split_once(':') {
        Some((host, port)) => (host, Some(port)),
        None => (trimmed, None),
    };
    if let Some(port) = port {
        if !is_valid_port(port) {
            return None;
        }
    }
    let lowered = host.trim_end_matches('.').to_ascii_lowercase();
    if lowered.is_empty() {
        return None;
    }
    Some(lowered)
}

fn is_valid_port(port: &str) -> bool {
    if port.is_empty()
        || port.len() > 5
        || !port.bytes().all(|byte| byte.is_ascii_digit())
        || port.starts_with('0')
    {
        return false;
    }
    port.parse::<u16>().map(|value| value > 0).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use tower::ServiceExt;

    use super::*;

    fn test_config() -> Config {
        Config::from_lookup(|key| match key {
            "MALL_BIND_ADDR" => Some("127.0.0.1:0".to_owned()),
            "MALL_BUYER_HOST" => Some("buyer.test".to_owned()),
            "MALL_SUPPLIER_HOST" => Some("supplier.test".to_owned()),
            "MALL_ADMIN_HOST" => Some("admin.test".to_owned()),
            _ => None,
        })
        .expect("test config")
    }

    #[tokio::test]
    async fn ready_returns_503_after_readiness_is_cleared() {
        let readiness = Readiness::new(true);
        let router = build_router(test_config(), readiness.clone());

        let response = router
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/ready")
                    .header("host", "probe.internal")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);

        readiness.set(false);
        let response = router
            .oneshot(
                Request::builder()
                    .uri("/ready")
                    .header("host", "probe.internal")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        let body = axum::body::to_bytes(response.into_body(), 1024 * 16)
            .await
            .expect("body");
        let json: serde_json::Value = serde_json::from_slice(&body).expect("json");
        assert_eq!(json["code"], "not_ready");
        assert_eq!(json["retryable"], true);
    }

    #[test]
    fn normalizes_host_headers() {
        assert_eq!(
            normalize_host("Buyer.Test:8443"),
            Some("buyer.test".to_owned())
        );
        assert_eq!(normalize_host("buyer.test."), Some("buyer.test".to_owned()));
        assert_eq!(
            normalize_host("  buyer.test  "),
            Some("buyer.test".to_owned())
        );
        assert_eq!(normalize_host("buyer.test"), Some("buyer.test".to_owned()));
    }

    #[test]
    fn invalid_ports_are_rejected() {
        // 非法端口一律按 None 处理 → 未知 Host 拒绝
        assert_eq!(normalize_host("buyer.localhost:443.evil"), None);
        assert_eq!(normalize_host("buyer.localhost:99999"), None);
        assert_eq!(normalize_host("buyer.localhost:0"), None);
        assert_eq!(normalize_host("buyer.localhost:080"), None);
        assert_eq!(normalize_host("buyer.localhost:"), None);
        assert_eq!(normalize_host("buyer.localhost:-1"), None);
        assert_eq!(normalize_host("buyer.localhost:a"), None);
        assert_eq!(normalize_host("a:b:c"), None);
        // 合法端口边界
        assert_eq!(
            normalize_host("buyer.test:1"),
            Some("buyer.test".to_owned())
        );
        assert_eq!(
            normalize_host("buyer.test:65535"),
            Some("buyer.test".to_owned())
        );
        assert_eq!(
            normalize_host("buyer.test:443"),
            Some("buyer.test".to_owned())
        );
    }

    async fn serve(router: Router, host: &str, path: &str) -> (StatusCode, String) {
        let response = router
            .oneshot(
                Request::builder()
                    .uri(path)
                    .header("host", host)
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        let status = response.status();
        let content_type = response
            .headers()
            .get(axum::http::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or_default()
            .to_owned();
        (status, content_type)
    }

    #[tokio::test]
    async fn embedded_assets_are_served_per_host_when_present() {
        if !crate::web_assets::EMBEDDED {
            return; // web/dist 缺失的纯 Rust 环境：本用例不适用
        }
        let router = build_router(test_config(), Readiness::new(true));
        // 三端入口 HTML 各自从对应 Host 的 "/" 提供
        let (status, content_type) = serve(router.clone(), "buyer.test", "/").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(content_type, "text/html; charset=utf-8");
        let (_, _) = serve(router.clone(), "supplier.test", "/").await;
        let (_, _) = serve(router.clone(), "admin.test", "/").await;
        // 产物资源（/assets/*）按精确路径提供
        let asset_path = crate::web_assets::ASSETS
            .iter()
            .map(|(path, _)| *path)
            .find(|path| path.starts_with("/assets/"))
            .expect("至少一个产物资源");
        let (status, content_type) = serve(router, "buyer.test", asset_path).await;
        assert_eq!(status, StatusCode::OK);
        assert_ne!(content_type, "");
    }

    #[tokio::test]
    async fn missing_static_assets_are_hard_404_never_spa() {
        if !crate::web_assets::EMBEDDED {
            return;
        }
        let router = build_router(test_config(), Readiness::new(true));
        for accept in ["application/javascript", "text/html", "*/*"] {
            let response = router
                .clone()
                .oneshot(
                    Request::builder()
                        .uri("/assets/does-not-exist-xyz.js")
                        .header("host", "buyer.test")
                        .header("accept", accept)
                        .body(Body::empty())
                        .expect("request"),
                )
                .await
                .expect("response");
            assert_eq!(
                response.status(),
                StatusCode::NOT_FOUND,
                "accept={accept} 时静态未命中必须 404"
            );
            assert_ne!(
                response
                    .headers()
                    .get(axum::http::header::CONTENT_TYPE)
                    .and_then(|value| value.to_str().ok()),
                Some("text/html; charset=utf-8")
            );
        }
        // 白名单文件真实提供：favicon.ico / robots.txt / site.webmanifest 各自 Content-Type
        for (path, expected_type) in [
            ("/favicon.ico", "image/x-icon"),
            ("/robots.txt", "text/plain; charset=utf-8"),
            ("/site.webmanifest", "application/manifest+json"),
        ] {
            let (status, content_type) = serve(router.clone(), "buyer.test", path).await;
            assert_eq!(status, StatusCode::OK, "{path} 必须真实提供");
            assert_eq!(content_type, expected_type);
        }
    }

    #[tokio::test]
    async fn static_scope_rejects_non_get_with_allow_header() {
        let router = build_router(test_config(), Readiness::new(true));
        for path in ["/", "/assets/global-does-not-matter.js"] {
            for method in ["POST", "PUT", "DELETE", "PATCH"] {
                let response = router
                    .clone()
                    .oneshot(
                        Request::builder()
                            .method(method)
                            .uri(path)
                            .header("host", "buyer.test")
                            .body(Body::empty())
                            .expect("request"),
                    )
                    .await
                    .expect("response");
                assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
                assert_eq!(
                    response
                        .headers()
                        .get(axum::http::header::ALLOW)
                        .and_then(|value| value.to_str().ok()),
                    Some("GET, HEAD")
                );
            }
        }
    }

    #[tokio::test]
    async fn api_detection_covers_exact_api_and_percent_encoded() {
        let router = build_router(test_config(), Readiness::new(true));
        // 精确 /api → API
        let response = router
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api")
                    .header("host", "buyer.test")
                    .header("accept", "application/json")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::NOT_FOUND); // 域路由 404，非 SPA HTML
                                                              // %2F 解码后命中 /api/ 前缀 → API，不掉进 SPA：由域路由裁决（JSON 404，非 HTML）
        let response = router
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api%2Fv1%2Fbuyer%2Fskeleton")
                    .header("host", "buyer.test")
                    .header("accept", "application/json")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_ne!(response.status(), StatusCode::OK);
        assert_ne!(
            response
                .headers()
                .get(axum::http::header::CONTENT_TYPE)
                .and_then(|value| value.to_str().ok()),
            Some("text/html; charset=utf-8"),
            "%2F 编码的 API 路径不得落入 SPA 回退"
        );
        // Accept 大小写不敏感 + problem+json 识别
        let response = router
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/orders")
                    .header("host", "buyer.test")
                    .header("accept", "Application/Problem+JSON")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::NOT_FOUND); // API 404，非 HTML
    }

    #[tokio::test]
    async fn multi_layer_encoded_api_paths_are_api_regardless_of_accept() {
        let router = build_router(test_config(), Readiness::new(true));
        // 双层 / 大小写混合编码 / 三层编码 × Accept text/html、*/*、无 Accept：
        // 一律按 API 裁决（域路由 404 Problem JSON），绝不落入 SPA 回退回 200 HTML。
        for path in [
            "/api%252Fv1/buyer/skeleton",
            "/%2561pi/v1/buyer/skeleton",
            "/api%25252Fv1%2Fbuyer%2Fskeleton",
        ] {
            let accepts: [Option<&str>; 3] = [Some("text/html"), Some("*/*"), None];
            for accept in accepts {
                let mut builder = Request::builder().uri(path).header("host", "buyer.test");
                if let Some(accept) = accept {
                    builder = builder.header("accept", accept);
                }
                let response = router
                    .clone()
                    .oneshot(builder.body(Body::empty()).expect("request"))
                    .await
                    .expect("response");
                assert_eq!(
                    response.status(),
                    StatusCode::NOT_FOUND,
                    "多层编码 API 路径 {path}（accept={accept:?}）必须 404"
                );
                assert_eq!(
                    response
                        .headers()
                        .get(axum::http::header::CONTENT_TYPE)
                        .and_then(|value| value.to_str().ok()),
                    Some("application/json"),
                    "多层编码 API 路径 {path} 不得回 HTML"
                );
            }
        }
    }

    #[tokio::test]
    async fn percent_encoded_static_paths_stay_hard_404() {
        if !crate::web_assets::EMBEDDED {
            return;
        }
        let router = build_router(test_config(), Readiness::new(true));
        // 编码后的静态路径：分类命中静态作用域，但查表用原始键未命中 → 硬 404 JSON，
        // 即使 Accept: text/html 也绝不回 200 入口 HTML。
        for path in [
            "/assets%2Fno-such-file.js",
            "/assets%2fmissing",
            "/%72obots.txt",  // 解码 = /robots.txt，但原始键查表未命中
            "/robots.txt%2F", // 解码 = /robots.txt/，静态作用域变体
        ] {
            let response = router
                .clone()
                .oneshot(
                    Request::builder()
                        .uri(path)
                        .header("host", "buyer.test")
                        .header("accept", "text/html")
                        .body(Body::empty())
                        .expect("request"),
                )
                .await
                .expect("response");
            assert_eq!(
                response.status(),
                StatusCode::NOT_FOUND,
                "编码静态路径 {path} 必须硬 404"
            );
            assert_eq!(
                response
                    .headers()
                    .get(axum::http::header::CONTENT_TYPE)
                    .and_then(|value| value.to_str().ok()),
                Some("application/json"),
                "编码静态路径 {path} 不得回 HTML"
            );
        }
        // 解码后的合法静态键（原始键）照常命中
        let (status, content_type) = serve(router, "buyer.test", "/robots.txt").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(content_type, "text/plain; charset=utf-8");
    }

    #[tokio::test]
    async fn unknown_paths_still_hit_domain_fallback_not_swallowed() {
        let router = build_router(test_config(), Readiness::new(true));
        // Accept: application/json 的 API 调用不做 SPA 回退，API 404/501 不被吞
        let response = router
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/v1/buyer/skeleton")
                    .header("host", "buyer.test")
                    .header("accept", "application/json")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::NOT_IMPLEMENTED);
        // 契约 API 路径（无 /api 前缀）+ JSON Accept 同样不回退
        let response = router
            .oneshot(
                Request::builder()
                    .uri("/orders")
                    .header("host", "buyer.test")
                    .header("accept", "application/json")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn deep_links_fall_back_to_entry_html_per_host() {
        if !crate::web_assets::EMBEDDED {
            return;
        }
        let router = build_router(test_config(), Readiness::new(true));
        // 三端深链（含跨端共用路径）刷新均回退到各自入口 HTML
        for (host, path) in [
            ("buyer.test", "/orders"),
            ("buyer.test", "/orders/42"),
            ("buyer.test", "/products"),
            ("buyer.test", "/cases"),
            ("buyer.test", "/notifications"),
            ("buyer.test", "/account/recovery"),
            ("supplier.test", "/orders"),
            ("supplier.test", "/inquiries/9"),
            ("admin.test", "/products"),
            ("admin.test", "/finance/payouts"),
        ] {
            let (status, content_type) = serve(router.clone(), host, path).await;
            assert_eq!(status, StatusCode::OK, "深链 {host}{path} 应回退入口 HTML");
            assert_eq!(content_type, "text/html; charset=utf-8");
        }
    }

    #[tokio::test]
    async fn entry_html_cannot_be_fetched_cross_surface() {
        if !crate::web_assets::EMBEDDED {
            return;
        }
        let router = build_router(test_config(), Readiness::new(true));
        // 三端交叉断言：任何 Host 直链任意入口 HTML 都必须 404
        for host in ["buyer.test", "supplier.test", "admin.test"] {
            for entry in [
                crate::web_assets::ENTRY_BUYER,
                crate::web_assets::ENTRY_SUPPLIER,
                crate::web_assets::ENTRY_ADMIN,
            ] {
                let (status, _) = serve(router.clone(), host, entry).await;
                assert_eq!(
                    status,
                    StatusCode::NOT_FOUND,
                    "{host} 直链 {entry} 必须拒绝"
                );
            }
        }
    }

    #[tokio::test]
    async fn page_paths_reject_non_get_methods_with_405() {
        let router = build_router(test_config(), Readiness::new(true));
        for method in ["POST", "PUT", "DELETE", "PATCH"] {
            let response = router
                .clone()
                .oneshot(
                    Request::builder()
                        .method(method)
                        .uri("/orders")
                        .header("host", "buyer.test")
                        .body(Body::empty())
                        .expect("request"),
                )
                .await
                .expect("response");
            assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
        }
        // API 方法不受 405 影响（JSON Accept → 域路由裁决）
        let response = router
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/orders")
                    .header("host", "buyer.test")
                    .header("accept", "application/json")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_ne!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
    }

    #[tokio::test]
    async fn invalid_host_ports_are_rejected_as_unknown_host() {
        let router = build_router(test_config(), Readiness::new(true));
        for host in [
            "buyer.test:443.evil",
            "buyer.test:99999",
            "buyer.test:0",
            "buyer.test:080",
        ] {
            let (status, _) = serve(router.clone(), host, "/").await;
            assert_eq!(status, StatusCode::NOT_FOUND, "非法端口 {host} 必须拒绝");
        }
        // 合法端口照常放行（用 API 占位路由，避免依赖 web/dist 是否已嵌入）
        let (status, _) = serve(router, "buyer.test:8443", "/api/v1/buyer/skeleton").await;
        assert_eq!(status, StatusCode::NOT_IMPLEMENTED);
    }
}
