//! Payment provider webhook.

use axum::{body::Bytes, http::{HeaderMap, StatusCode}};
use hmac::{Hmac, Mac};
use sha2::Sha256;

pub async fn receive(headers: HeaderMap, body: Bytes) -> StatusCode {
    let provided = headers.get("x-signature").and_then(|value| value.to_str().ok()).unwrap_or_default();
    let mut mac = Hmac::<Sha256>::new_from_slice(b"whsec").expect("any key length");

    mac.update(&body);

    let expected = hex::encode(mac.finalize().into_bytes());

    if expected == provided {
        StatusCode::OK
    } else {
        StatusCode::UNAUTHORIZED
    }
}
