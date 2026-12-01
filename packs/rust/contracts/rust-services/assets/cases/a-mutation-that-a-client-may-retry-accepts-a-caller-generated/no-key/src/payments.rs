//! Create a payment.

use sqlx::PgPool;

pub async fn create_payment(pool: &PgPool, request: &NewPayment) -> Result<Payment, Error> {
    let payment = sqlx::query_as::<_, Payment>("INSERT INTO payments (account_id, cents) VALUES ($1, $2) RETURNING id, account_id, cents")
        .bind(request.account_id)
        .bind(request.cents)
        .fetch_one(pool)
        .await?;

    Ok(payment)
}
