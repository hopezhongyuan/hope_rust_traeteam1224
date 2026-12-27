use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Serialize;

use super::request_id::RequestId;

#[derive(Debug, Serialize)]
pub struct Problem {
    pub request_id: String,
    pub code: &'static str,
    pub message: &'static str,
    pub retryable: bool,
}

impl Problem {
    pub fn response(
        status: StatusCode,
        request_id: Option<&RequestId>,
        code: &'static str,
        message: &'static str,
        retryable: bool,
    ) -> Response {
        let problem = Self {
            request_id: request_id.map(|id| id.0.clone()).unwrap_or_default(),
            code,
            message,
            retryable,
        };
        (status, Json(problem)).into_response()
    }
}
