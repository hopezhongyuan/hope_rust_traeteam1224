use std::time::Duration;

use axum::extract::Extension;
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::get;
use axum::{middleware, Router};

use crate::http::callback;
use crate::http::common::domain::{domain_middleware, not_found, DomainMiddleware};
use crate::http::common::problem::Problem;
use crate::http::common::request_id::RequestId;

pub fn router(timeout: Duration) -> Router {
    Router::new()
        .merge(callback::router())
        .route("/api/v1/supplier/skeleton", get(skeleton))
        .fallback(not_found)
        .layer(middleware::from_fn_with_state(
            DomainMiddleware::new("supplier", timeout),
            domain_middleware,
        ))
}

async fn skeleton(Extension(request_id): Extension<RequestId>) -> Response {
    Problem::response(
        StatusCode::NOT_IMPLEMENTED,
        Some(&request_id),
        "not_implemented",
        "supplier domain routes are not implemented in I0-01",
        false,
    )
}
