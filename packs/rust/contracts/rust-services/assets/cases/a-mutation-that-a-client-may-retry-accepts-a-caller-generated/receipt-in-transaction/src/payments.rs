//! Create a payment.

use sqlx::PgPool;
use uuid::Uuid;

pub async fn create_payment(pool: &PgPool, key: Uuid, request: &NewPayment) -> Result<Payment, Error> {
    let mut tx = pool.begin().await?;

    let payment = sqlx::query_as::<_, Payment>("INSERT INTO payments (account_id, cents) VALUES ($1, $2) RETURNING id, account_id, cents")
        .bind(request.account_id)
        .bind(request.cents)
        .fetch_one(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO receipts (key, payment_id) VALUES ($1, $2)").bind(key).bind(payment.id).execute(&mut *tx).await?;

    tx.commit().await?;

    Ok(payment)
}
