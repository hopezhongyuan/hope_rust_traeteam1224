use std::time::Instant;

use axum::extract::Request;
use axum::http::header::HeaderName;
use axum::http::HeaderValue;
use axum::middleware::Next;
use axum::response::Response;
use tracing::Instrument;
use uuid::Uuid;

pub const REQUEST_ID_HEADER: &str = "x-request-id";
const REQUEST_ID_HEADER_NAME: HeaderName = HeaderName::from_static(REQUEST_ID_HEADER);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RequestId(pub String);

pub fn resolve(incoming: Option<&str>) -> String {
    match incoming {
        Some(value) if is_valid(value) => value.to_owned(),
        _ => Uuid::new_v4().to_string(),
    }
}

pub fn is_valid(value: &str) -> bool {
    (8..=128).contains(&value.len())
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
}

pub async fn middleware(mut request: Request, next: Next) -> Response {
    let incoming = request
        .headers()
        .get(REQUEST_ID_HEADER)
        .and_then(|value| value.to_str().ok());
    let request_id = resolve(incoming);
    request
        .extensions_mut()
        .insert(RequestId(request_id.clone()));

    let method = request.method().clone();
    let path = request.uri().path().to_owned();
    let span = tracing::info_span!(
        "http_request",
        request_id = %request_id,
        method = %method,
        path = %path
    );
    let started = Instant::now();
    let mut response = next.run(request).instrument(span.clone()).await;

    if let Ok(value) = HeaderValue::from_str(&request_id) {
        response.headers_mut().insert(REQUEST_ID_HEADER_NAME, value);
    }
    tracing::info!(
        parent: &span,
        request_id = %request_id,
        status = response.status().as_u16(),
        elapsed_ms = started.elapsed().as_millis() as u64,
        "request completed"
    );
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_valid_incoming_ids() {
        let valid = "req-12345678_abc.def";
        assert!(is_valid(valid));
        assert_eq!(resolve(Some(valid)), valid);
        assert!(is_valid(&Uuid::new_v4().to_string()));
    }

    #[test]
    fn replaces_invalid_or_missing_ids_with_uuid() {
        for incoming in [
            None,
            Some(""),
            Some("short"),
            Some("has space"),
            Some(&"a".repeat(129)),
        ] {
            let resolved = resolve(incoming);
            assert_ne!(resolved, incoming.unwrap_or_default());
            assert!(
                is_valid(&resolved),
                "generated id must be valid: {resolved}"
            );
            assert_eq!(resolved.len(), 36);
        }
    }
}
