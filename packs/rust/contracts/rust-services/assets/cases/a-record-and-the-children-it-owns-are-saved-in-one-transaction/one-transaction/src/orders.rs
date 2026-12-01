//! Save an order with its lines.

use sqlx::PgPool;

pub async fn save_order(pool: &PgPool, order: &Order, expected_revision: i32) -> Result<(), SaveError> {
    let mut tx = pool.begin().await?;

    let updated = sqlx::query("UPDATE orders SET note = $1, revision = revision + 1 WHERE id = $2 AND revision = $3")
        .bind(&order.note)
        .bind(order.id)
        .bind(expected_revision)
        .execute(&mut *tx)
        .await?;
    if updated.rows_affected() == 0 {
        return Err(SaveError::Conflict);
    }

    sqlx::query("DELETE FROM order_lines WHERE order_id = $1").bind(order.id).execute(&mut *tx).await?;
    for line in &order.lines {
        sqlx::query("INSERT INTO order_lines (order_id, sku, quantity) VALUES ($1, $2, $3)").bind(order.id).bind(&line.sku).bind(line.quantity).execute(&mut *tx).await?;
    }

    tx.commit().await?;

    Ok(())
}
