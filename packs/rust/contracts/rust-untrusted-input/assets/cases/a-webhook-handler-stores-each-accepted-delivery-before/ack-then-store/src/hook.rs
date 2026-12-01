//! Provider webhook, after verification.

use axum::{body::Bytes, extract::State, http::{HeaderMap, StatusCode}};
use sqlx::PgPool;

pub async fn accept(State(pool): State<PgPool>, headers: HeaderMap, body: Bytes) -> StatusCode {
    let Some(delivery) = headers.get("x-delivery-id").and_then(|value| value.to_str().ok()).map(str::to_owned) else {
        return StatusCode::BAD_REQUEST;
    };

    tokio::spawn(async move {
        let _ = sqlx::query("INSERT INTO deliveries (delivery_id, body) VALUES ($1, $2) ON CONFLICT (delivery_id) DO NOTHING")
            .bind(delivery)
            .bind(body.to_vec())
            .execute(&pool)
            .await;
    });

    StatusCode::OK
}
