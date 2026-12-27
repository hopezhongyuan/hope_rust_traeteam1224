use axum::extract::Request;
use axum::http::header::HOST;
use axum::http::StatusCode;
use axum::middleware::Next;
use axum::response::Response;

use super::problem::Problem;
use super::request_id::RequestId;

/// 按 RFC 9112 §3.2 拒绝多于一个 Host 头的请求，避免首/末值解析差异导致 Host 混淆。
pub async fn reject_duplicate_host(request: Request, next: Next) -> Response {
    if request.headers().get_all(HOST).iter().count() > 1 {
        let request_id = request.extensions().get::<RequestId>();
        return Problem::response(
            StatusCode::BAD_REQUEST,
            request_id,
            "invalid_host",
            "multiple Host headers are not allowed",
            false,
        );
    }
    next.run(request).await
}
