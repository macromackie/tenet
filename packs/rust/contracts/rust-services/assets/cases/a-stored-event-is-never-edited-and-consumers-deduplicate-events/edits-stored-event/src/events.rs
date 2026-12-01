//! Store and consume order events.

use sqlx::PgPool;
use uuid::Uuid;

pub async fn record(pool: &PgPool, event: &Event) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO events (id, kind, order_id, at) VALUES ($1, $2, $3, $4)").bind(event.id).bind(&event.kind).bind(event.order_id).bind(event.at).execute(pool).await?;

    Ok(())
}

pub async fn correct_order(pool: &PgPool, event_id: Uuid, order_id: i64) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE events SET order_id = $1 WHERE id = $2").bind(order_id).bind(event_id).execute(pool).await?;

    Ok(())
}
