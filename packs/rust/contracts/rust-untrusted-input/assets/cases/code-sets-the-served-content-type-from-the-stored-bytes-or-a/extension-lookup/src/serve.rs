//! Serve a stored upload.

use axum::{http::{HeaderValue, header}, response::Response};

pub struct Upload {
    pub filename: String,
    pub bytes: Vec<u8>,
}

pub fn respond(upload: Upload) -> Response {
    let kind = mime_guess::from_path(&upload.filename).first_or_octet_stream();
    let mut response = Response::new(upload.bytes.into());

    response.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_str(kind.as_ref()).expect("a mime type is a header value"));

    response
}
