//! Serve a stored upload.

use axum::{http::{HeaderValue, header}, response::Response};

const INLINE: [&str; 3] = ["image/png", "image/jpeg", "image/gif"];

pub fn respond(kind: &'static str, bytes: Vec<u8>) -> Response {
    let mut response = Response::new(bytes.into());
    let headers = response.headers_mut();

    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(kind));
    headers.insert("x-content-type-options", HeaderValue::from_static("nosniff"));

    if !INLINE.contains(&kind) {
        headers.insert(header::CONTENT_DISPOSITION, HeaderValue::from_static("attachment"));
    }

    response
}
