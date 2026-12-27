use axum::extract::{Extension, Path};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::post;
use axum::Router;

use crate::http::common::problem::Problem;
use crate::http::common::request_id::RequestId;

pub fn router() -> Router {
    Router::new().route("/api/v1/callbacks/{channel}", post(callback))
}

async fn callback(
    Path(channel): Path<String>,
    Extension(request_id): Extension<RequestId>,
) -> Response {
    // 占位：不读取、不记录原始报文、签名或凭据，避免敏感数据进入日志。
    tracing::info!(
        channel_len = channel.len(),
        "callback placeholder reached; handling not implemented in I0-01"
    );
    Problem::response(
        StatusCode::NOT_IMPLEMENTED,
        Some(&request_id),
        "not_implemented",
        "payment callbacks are not implemented in I0-01",
        false,
    )
}
