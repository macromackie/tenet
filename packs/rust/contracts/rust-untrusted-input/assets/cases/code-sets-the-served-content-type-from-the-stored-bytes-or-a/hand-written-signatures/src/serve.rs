//! Serve a stored upload.

use axum::{http::{HeaderValue, header}, response::Response};

fn type_of(bytes: &[u8]) -> &'static str {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        "image/jpeg"
    } else if bytes.starts_with(b"GIF8") {
        "image/gif"
    } else {
        "application/octet-stream"
    }
}

pub fn respond(bytes: Vec<u8>) -> Response {
    let kind = HeaderValue::from_static(type_of(&bytes));
    let mut response = Response::new(bytes.into());

    response.headers_mut().insert(header::CONTENT_TYPE, kind);

    response
}
