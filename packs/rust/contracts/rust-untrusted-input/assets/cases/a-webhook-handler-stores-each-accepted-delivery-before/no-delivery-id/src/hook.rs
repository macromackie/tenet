//! Provider webhook, after verification.

use axum::{body::Bytes, extract::State, http::StatusCode};
use sqlx::PgPool;

pub async fn accept(State(pool): State<PgPool>, body: Bytes) -> StatusCode {
    let stored = sqlx::query("INSERT INTO deliveries (id, body) VALUES (gen_random_uuid(), $1)").bind(body.as_ref()).execute(&pool).await;

    match stored {
        Ok(_) => StatusCode::OK,
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR,
    }
}
