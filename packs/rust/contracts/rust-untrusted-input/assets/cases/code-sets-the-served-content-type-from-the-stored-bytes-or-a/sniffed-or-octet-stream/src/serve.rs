//! Serve a stored upload.

use axum::{http::{HeaderValue, header}, response::Response};

pub fn respond(bytes: Vec<u8>) -> Response {
    let kind = infer::get(&bytes).map_or("application/octet-stream", |found| found.mime_type());
    let mut response = Response::new(bytes.into());

    response.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static(kind));

    response
}
