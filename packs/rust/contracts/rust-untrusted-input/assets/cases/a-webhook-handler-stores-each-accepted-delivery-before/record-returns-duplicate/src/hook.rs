//! Provider webhook, after verification.

use axum::{body::Bytes, extract::State, http::{HeaderMap, StatusCode}};
use sqlx::PgPool;

use crate::inbox::{self, Recorded};

pub async fn accept(State(pool): State<PgPool>, headers: HeaderMap, body: Bytes) -> StatusCode {
    let id = headers.get("x-delivery-id").and_then(|value| value.to_str().ok());

    match id {
        None => StatusCode::BAD_REQUEST,
        Some(id) => match inbox::record(&pool, id, &body).await {
            Ok(Recorded::New | Recorded::Duplicate) => StatusCode::OK,
            Err(_) => StatusCode::INTERNAL_SERVER_ERROR,
        },
    }
}
