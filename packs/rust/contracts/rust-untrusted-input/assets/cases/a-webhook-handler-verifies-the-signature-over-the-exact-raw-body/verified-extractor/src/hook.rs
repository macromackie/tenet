//! Payment provider webhook.

use axum::http::StatusCode;
use serde::Deserialize;

use crate::verified::Verified;

#[derive(Deserialize)]
struct Event {
    id: String,
}

pub async fn receive(Verified(body): Verified) -> StatusCode {
    match serde_json::from_slice::<Event>(&body) {
        Ok(event) => {
            println!("{}", event.id);
            StatusCode::OK
        }
        Err(_) => StatusCode::BAD_REQUEST,
    }
}
