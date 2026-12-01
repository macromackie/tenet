//! Serve a stored upload.

use axum::{http::{HeaderName, HeaderValue, header}, response::Response};

enum Disposition {
    Inline,
    Attachment,
}

impl Disposition {
    fn of(kind: &str) -> Self {
        if matches!(kind, "image/png" | "image/jpeg" | "image/gif") { Self::Inline } else { Self::Attachment }
    }
}

pub fn respond(kind: &'static str, bytes: Vec<u8>) -> Response {
    let mut response = Response::new(bytes.into());
    let mut set = |name: HeaderName, value: &'static str| response.headers_mut().insert(name, HeaderValue::from_static(value));

    set(header::CONTENT_TYPE, kind);
    set(HeaderName::from_static("x-content-type-options"), "nosniff");

    match Disposition::of(kind) {
        Disposition::Inline => set(header::CONTENT_DISPOSITION, "inline"),
        Disposition::Attachment => set(header::CONTENT_DISPOSITION, "attachment"),
    };

    response
}
