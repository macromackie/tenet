//! Place an order.

use sqlx::PgPool;

pub async fn place_order(pool: &PgPool, rates: &RatesClient, order: &NewOrder) -> Result<i64, Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("UPDATE customers SET last_order_at = now() WHERE id = $1").bind(order.customer_id).execute(&mut *tx).await?;

    let rate = rates.fetch_rate(&order.currency).await?;

    let (id,): (i64,) = sqlx::query_as("INSERT INTO orders (customer_id, cents) VALUES ($1, $2) RETURNING id").bind(order.customer_id).bind(order.cents * rate).fetch_one(&mut *tx).await?;
    tx.commit().await?;

    Ok(id)
}
