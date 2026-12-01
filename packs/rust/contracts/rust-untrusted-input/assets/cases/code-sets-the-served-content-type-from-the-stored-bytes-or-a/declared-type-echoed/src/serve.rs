//! Store and serve an upload.

use axum::{body::Bytes, http::{HeaderMap, HeaderValue, header}, response::Response};

pub struct Stored {
    pub content_type: HeaderValue,
    pub bytes: Bytes,
}

pub fn store(headers: &HeaderMap, bytes: Bytes) -> Stored {
    let content_type = headers.get(header::CONTENT_TYPE).cloned().unwrap_or(HeaderValue::from_static("application/octet-stream"));

    Stored { content_type, bytes }
}

pub fn respond(stored: Stored) -> Response {
    let mut response = Response::new(stored.bytes.into());

    response.headers_mut().insert(header::CONTENT_TYPE, stored.content_type);

    response
}
