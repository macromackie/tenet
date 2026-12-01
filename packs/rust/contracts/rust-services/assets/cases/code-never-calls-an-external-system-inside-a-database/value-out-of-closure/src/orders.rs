//! Place an order.

use sqlx::PgPool;

pub async fn place_order(pool: &PgPool, mailer: &Mailer, order: NewOrder) -> Result<i64, Error> {
    let customer_id = order.customer_id;

    let id = in_transaction(pool, |tx| {
        Box::pin(async move {
            let (id,): (i64,) = sqlx::query_as("INSERT INTO orders (customer_id, cents) VALUES ($1, $2) RETURNING id").bind(order.customer_id).bind(order.cents).fetch_one(&mut **tx).await?;
            Ok(id)
        })
    })
    .await?;

    mailer.send_confirmation(customer_id, id).await;

    Ok(id)
}
