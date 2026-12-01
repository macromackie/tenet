//! Create a payment.

use axum::http::HeaderMap;
use sqlx::PgPool;

pub async fn post_payment(pool: &PgPool, headers: &HeaderMap, body: NewPayment) -> Result<Payment, Error> {
    let key = headers.get("idempotency-key").ok_or(Error::MissingKey)?.to_str()?.to_owned();

    in_transaction(pool, |tx| {
        Box::pin(async move {
            let payment = insert_payment(tx, &body).await?;
            record_receipt(tx, &key, payment.id).await?;
            Ok(payment)
        })
    })
    .await
}
