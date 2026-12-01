//! Save an order with its lines.

use sqlx::PgPool;

pub async fn save_order(pool: &PgPool, order: &Order, expected_revision: i32) -> Result<(), SaveError> {
    let mut tx = pool.begin().await?;

    let (stored,): (i32,) = sqlx::query_as("SELECT revision FROM orders WHERE id = $1 FOR UPDATE").bind(order.id).fetch_one(&mut *tx).await?;
    if stored != expected_revision {
        tx.rollback().await?;
        return Err(SaveError::Conflict);
    }

    replace_lines(&mut tx, order.id, &order.lines).await?;
    sqlx::query("UPDATE orders SET note = $1, revision = $2 WHERE id = $3").bind(&order.note).bind(stored + 1).bind(order.id).execute(&mut *tx).await?;

    tx.commit().await?;

    Ok(())
}
