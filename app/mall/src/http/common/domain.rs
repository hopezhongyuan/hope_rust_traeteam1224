use std::time::Duration;

use axum::extract::{Extension, Request, State};
use axum::http::header::HeaderName;
use axum::http::{HeaderValue, StatusCode};
use axum::middleware::Next;
use axum::response::Response;

use super::problem::Problem;
use super::request_id::RequestId;

const DOMAIN_HEADER: HeaderName = HeaderName::from_static("x-mall-domain");

#[derive(Debug, Clone)]
pub struct DomainMiddleware {
    scope: &'static str,
    timeout: Duration,
}

impl DomainMiddleware {
    pub fn new(scope: &'static str, timeout: Duration) -> Self {
        Self { scope, timeout }
    }
}

pub async fn domain_middleware(
    State(middleware): State<DomainMiddleware>,
    request: Request,
    next: Next,
) -> Response {
    let request_id = request.extensions().get::<RequestId>().cloned();
    let scope = middleware.scope;
    let mut response = match tokio::time::timeout(middleware.timeout, next.run(request)).await {
        Ok(response) => response,
        Err(_) => {
            tracing::warn!(
                domain = scope,
                timeout_ms = middleware.timeout.as_millis() as u64,
                "domain request timed out"
            );
            Problem::response(
                StatusCode::GATEWAY_TIMEOUT,
                request_id.as_ref(),
                "request_timeout",
                "request timed out",
                true,
            )
        }
    };
    response
        .headers_mut()
        .insert(DOMAIN_HEADER, HeaderValue::from_static(scope));
    response
}

pub async fn not_found(Extension(request_id): Extension<RequestId>) -> Response {
    Problem::response(
        StatusCode::NOT_FOUND,
        Some(&request_id),
        "not_found",
        "resource not found",
        false,
    )
}
