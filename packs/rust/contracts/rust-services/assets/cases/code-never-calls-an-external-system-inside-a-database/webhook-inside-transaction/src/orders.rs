//! Place an order.

use sqlx::PgPool;

pub async fn place_order(pool: &PgPool, http: &reqwest::Client, order: &NewOrder) -> Result<i64, Error> {
    let mut tx = pool.begin().await?;
    let (id,): (i64,) = sqlx::query_as("INSERT INTO orders (customer_id, cents) VALUES ($1, $2) RETURNING id").bind(order.customer_id).bind(order.cents).fetch_one(&mut *tx).await?;

    http.post("https://hooks.example.test/orders").json(&id).send().await?;

    tx.commit().await?;

    Ok(id)
}
