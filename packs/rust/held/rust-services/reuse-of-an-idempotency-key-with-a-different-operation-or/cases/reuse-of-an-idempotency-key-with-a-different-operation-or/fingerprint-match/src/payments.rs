//! Create a payment.

use sqlx::PgPool;
use uuid::Uuid;

pub async fn create_payment(pool: &PgPool, key: Uuid, request: &NewPayment) -> Result<Payment, Error> {
    let fingerprint = sha256_hex(&format!("create_payment:{}:{}", request.account_id, request.cents));

    if let Some(receipt) = find_receipt(pool, key).await? {
        if receipt.fingerprint != fingerprint {
            return Err(Error::KeyConflict);
        }
        return Ok(receipt.payment);
    }

    insert_payment_with_receipt(pool, key, &fingerprint, request).await
}
