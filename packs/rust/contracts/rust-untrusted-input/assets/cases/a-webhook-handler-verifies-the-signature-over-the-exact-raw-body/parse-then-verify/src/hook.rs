//! Payment provider webhook.

use axum::{Json, http::{HeaderMap, StatusCode}};
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;

#[derive(Deserialize, Serialize)]
pub struct Event {
    id: String,
    kind: String,
}

pub async fn receive(headers: HeaderMap, Json(event): Json<Event>) -> StatusCode {
    let Some(signature) = headers.get("x-signature").and_then(|value| value.to_str().ok()).and_then(|hex| hex::decode(hex).ok()) else {
        return StatusCode::UNAUTHORIZED;
    };
    let mut mac = Hmac::<Sha256>::new_from_slice(b"whsec").expect("any key length");

    mac.update(&serde_json::to_vec(&event).expect("serializes"));

    if mac.verify_slice(&signature).is_err() {
        return StatusCode::UNAUTHORIZED;
    }

    println!("{} {}", event.id, event.kind);

    StatusCode::OK
}
