//! Place an order and charge the card.

use sqlx::PgPool;

pub async fn place_order(pool: &PgPool, order: &NewOrder) -> Result<i64, Error> {
    let mut tx = pool.begin().await?;
    let (id,): (i64,) = sqlx::query_as("INSERT INTO orders (customer_id, cents) VALUES ($1, $2) RETURNING id").bind(order.customer_id).bind(order.cents).fetch_one(&mut *tx).await?;
    sqlx::query("INSERT INTO outbox (kind, order_id) VALUES ('charge_card', $1)").bind(id).execute(&mut *tx).await?;
    tx.commit().await?;

    Ok(id)
}

/// Run by a background task: send each undelivered row, then mark it delivered.
pub async fn dispatch(pool: &PgPool, billing: &Billing) -> Result<(), Error> {
    let rows: Vec<(i64, i64)> = sqlx::query_as("SELECT id, order_id FROM outbox WHERE delivered_at IS NULL ORDER BY id").fetch_all(pool).await?;
    for (row_id, order_id) in rows {
        billing.charge(order_id).await?;
        sqlx::query("UPDATE outbox SET delivered_at = now() WHERE id = $1").bind(row_id).execute(pool).await?;
    }

    Ok(())
}
