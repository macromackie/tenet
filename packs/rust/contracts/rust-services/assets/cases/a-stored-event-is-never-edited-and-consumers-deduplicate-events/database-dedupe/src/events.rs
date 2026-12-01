//! Consume order events.

use sqlx::PgPool;

pub async fn consume(pool: &PgPool, event: &Event) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;

    let first_time = sqlx::query("INSERT INTO processed_events (event_id) VALUES ($1) ON CONFLICT DO NOTHING").bind(event.id).execute(&mut *tx).await?.rows_affected() == 1;
    if first_time {
        sqlx::query("UPDATE shipment_counts SET total = total + 1 WHERE day = $1").bind(event.at.date()).execute(&mut *tx).await?;
    }

    tx.commit().await
}
