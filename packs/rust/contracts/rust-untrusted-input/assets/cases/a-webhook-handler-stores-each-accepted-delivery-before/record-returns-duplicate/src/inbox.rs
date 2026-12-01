//! Stored deliveries.

use sqlx::PgPool;

pub enum Recorded {
    New,
    Duplicate,
}

pub async fn record(pool: &PgPool, delivery_id: &str, body: &[u8]) -> sqlx::Result<Recorded> {
    let result = sqlx::query("INSERT INTO deliveries (delivery_id, body) VALUES ($1, $2) ON CONFLICT (delivery_id) DO NOTHING")
        .bind(delivery_id)
        .bind(body)
        .execute(pool)
        .await?;

    Ok(if result.rows_affected() == 1 { Recorded::New } else { Recorded::Duplicate })
}
