//! Payment provider webhook.

use axum::{body::Bytes, http::{HeaderMap, StatusCode}};
use hmac::{Hmac, Mac};
use serde::Deserialize;
use sha2::Sha256;

#[derive(Deserialize)]
struct Event {
    id: String,
    kind: String,
}

pub async fn receive(headers: HeaderMap, body: Bytes) -> StatusCode {
    let Some(signature) = headers.get("x-signature").and_then(|value| value.to_str().ok()).and_then(|hex| hex::decode(hex).ok()) else {
        return StatusCode::UNAUTHORIZED;
    };
    let mut mac = Hmac::<Sha256>::new_from_slice(b"whsec").expect("any key length");

    mac.update(&body);

    if mac.verify_slice(&signature).is_err() {
        return StatusCode::UNAUTHORIZED;
    }

    match serde_json::from_slice::<Event>(&body) {
        Ok(event) => {
            println!("{} {}", event.id, event.kind);
            StatusCode::OK
        }
        Err(_) => StatusCode::BAD_REQUEST,
    }
}
