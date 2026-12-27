pub mod admin;
pub mod buyer;
pub mod callback;
pub mod common;
pub mod supplier;

use std::sync::Arc;

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{header, StatusCode};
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
        .map(normalize_host)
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

    // I0-03 嵌入式静态资源：仅对已知 Host 提供。路径 "/" 返回该端入口 HTML；
    // 其余精确命中嵌入表（如 /assets/*）时返回产物。未命中交还域路由，
    // API 404 不会被静态回退吞掉。
    let path = request.uri().path();
    let asset = if web_assets::EMBEDDED {
        if path == "/" {
            web_assets::lookup(entry)
        } else {
            web_assets::lookup(path)
        }
    } else {
        None
    };
    if let Some(asset) = asset {
        return static_asset_response(asset, request_id.as_ref());
    }

    match router.clone().oneshot(request).await {
        Ok(response) => response,
        Err(error) => match error {},
    }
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

fn normalize_host(raw: &str) -> String {
    let trimmed = raw.trim();
    let without_port = trimmed.split(':').next().unwrap_or_default();
    without_port.trim_end_matches('.').to_ascii_lowercase()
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
        assert_eq!(normalize_host("Buyer.Test:8443"), "buyer.test");
        assert_eq!(normalize_host("buyer.test."), "buyer.test");
        assert_eq!(normalize_host("  buyer.test  "), "buyer.test");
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
    async fn unknown_paths_still_hit_domain_fallback_not_swallowed() {
        let router = build_router(test_config(), Readiness::new(true));
        let (status, _) = serve(router, "buyer.test", "/api/v1/buyer/skeleton").await;
        // 域路由未实现接口返回 501 Problem（不被静态回退吞掉）
        assert_eq!(status, StatusCode::NOT_IMPLEMENTED);
    }
}
