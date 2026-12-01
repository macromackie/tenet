//! Order events.

use sqlx::PgPool;

pub struct PaymentReceived {
    pub event_id: uuid::Uuid,
    pub order_id: i64,
    pub received_at: i64,
}

pub async fn on_payment_received(pool: &PgPool, event: &PaymentReceived) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE orders SET status = 'paid' WHERE id = $1").bind(event.order_id).execute(pool).await?;

    Ok(())
}
