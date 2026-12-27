use axum::extract::{Extension, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;

use super::problem::Problem;
use super::request_id::RequestId;
use crate::http::AppState;

pub async fn live() -> impl IntoResponse {
    (StatusCode::OK, Json(json!({ "status": "live" })))
}

pub async fn ready(
    State(state): State<AppState>,
    Extension(request_id): Extension<RequestId>,
) -> Response {
    if state.readiness.is_ready() {
        (StatusCode::OK, Json(json!({ "status": "ready" }))).into_response()
    } else {
        Problem::response(
            StatusCode::SERVICE_UNAVAILABLE,
            Some(&request_id),
            "not_ready",
            "service is draining",
            true,
        )
    }
}
