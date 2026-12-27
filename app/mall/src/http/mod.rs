pub mod admin;
pub mod buyer;
pub mod callback;
pub mod common;
pub mod supplier;

use std::sync::Arc;

use axum::extract::{Request, State};
use axum::http::StatusCode;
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

    let router = if host == state.config.buyer_host {
        &state.domains.buyer
    } else if host == state.config.supplier_host {
        &state.domains.supplier
    } else if host == state.config.admin_host {
        &state.domains.admin
    } else {
        return Problem::response(
            StatusCode::NOT_FOUND,
            request_id.as_ref(),
            "unknown_host",
            "host is not configured",
            false,
        );
    };

    match router.clone().oneshot(request).await {
        Ok(response) => response,
        Err(error) => match error {},
    }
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
}
