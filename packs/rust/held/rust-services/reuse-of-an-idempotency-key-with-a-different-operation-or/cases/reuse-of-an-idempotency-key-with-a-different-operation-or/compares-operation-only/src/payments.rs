//! Handle a mutation under an idempotency key.

use sqlx::PgPool;
use uuid::Uuid;

pub async fn handle(pool: &PgPool, key: Uuid, operation: &str, request: &NewPayment) -> Result<Payment, Error> {
    if let Some(receipt) = find_receipt(pool, key).await? {
        if receipt.operation != operation {
            return Err(Error::KeyConflict);
        }
        return Ok(receipt.payment);
    }

    insert_payment_with_receipt(pool, key, operation, request).await
}
