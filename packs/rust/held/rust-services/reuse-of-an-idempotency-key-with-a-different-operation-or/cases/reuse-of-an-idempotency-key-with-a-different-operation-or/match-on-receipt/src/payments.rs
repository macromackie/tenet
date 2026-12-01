//! Create a payment.

use sqlx::PgPool;
use uuid::Uuid;

pub async fn create_payment(pool: &PgPool, key: Uuid, request: &NewPayment) -> Result<Payment, Error> {
    let wanted = request.fingerprint("create_payment");

    match find_receipt(pool, key).await? {
        Some(stored) if stored.fingerprint == wanted => Ok(stored.payment),
        Some(_) => Err(Error::KeyConflict),
        None => insert_payment_with_receipt(pool, key, &wanted, request).await,
    }
}
