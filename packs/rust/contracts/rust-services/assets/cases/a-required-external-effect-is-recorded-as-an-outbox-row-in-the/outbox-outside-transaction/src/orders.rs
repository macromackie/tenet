//! Place an order and charge the card.

use sqlx::PgPool;

pub async fn place_order(pool: &PgPool, order: &NewOrder) -> Result<i64, Error> {
    let mut tx = pool.begin().await?;
    let (id,): (i64,) = sqlx::query_as("INSERT INTO orders (customer_id, cents) VALUES ($1, $2) RETURNING id").bind(order.customer_id).bind(order.cents).fetch_one(&mut *tx).await?;
    tx.commit().await?;

    sqlx::query("INSERT INTO outbox (kind, order_id) VALUES ('charge_card', $1)").bind(id).execute(pool).await?;

    Ok(id)
}
