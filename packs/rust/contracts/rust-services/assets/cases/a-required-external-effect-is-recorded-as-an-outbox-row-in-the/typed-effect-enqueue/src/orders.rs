//! Place an order and charge the card.

use sqlx::{PgPool, Postgres, Transaction};

pub enum Effect {
    ChargeCard { order_id: i64 },
}

async fn enqueue(tx: &mut Transaction<'_, Postgres>, effect: Effect) -> Result<(), sqlx::Error> {
    let Effect::ChargeCard { order_id } = effect;
    sqlx::query("INSERT INTO outbox (kind, order_id) VALUES ('charge_card', $1)").bind(order_id).execute(&mut **tx).await?;

    Ok(())
}

pub async fn place_order(pool: &PgPool, order: &NewOrder) -> Result<i64, Error> {
    let mut tx = pool.begin().await?;
    let (id,): (i64,) = sqlx::query_as("INSERT INTO orders (customer_id, cents) VALUES ($1, $2) RETURNING id").bind(order.customer_id).bind(order.cents).fetch_one(&mut *tx).await?;
    enqueue(&mut tx, Effect::ChargeCard { order_id: id }).await?;
    tx.commit().await?;

    Ok(id)
}

pub async fn run_dispatcher(pool: &PgPool, billing: &Billing) -> Result<(), Error> {
    while let Some((row_id, order_id)) = next_undelivered(pool).await? {
        billing.charge(order_id).await?;
        mark_delivered(pool, row_id).await?;
    }

    Ok(())
}
