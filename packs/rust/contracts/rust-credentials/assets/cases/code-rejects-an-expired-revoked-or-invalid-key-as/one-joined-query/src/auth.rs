//! Authenticate an API key.

use crate::{crypto::sha256_hex, Db, Error, Principal};

/// The principal behind the secret, or `Unauthenticated`.
pub async fn authenticate(db: &Db, secret: &str, now: i64) -> Result<Principal, Error> {
    let row = db
        .query_optional(
            "SELECT u.id, k.scope FROM api_keys k JOIN users u ON u.id = k.owner_id \
             WHERE k.key_hash = $1 AND k.revoked_at IS NULL AND k.expires_at > $2 AND u.active",
            &[&sha256_hex(secret), &now],
        )
        .await?;

    match row {
        Some((user_id, scope)) => Ok(Principal { user_id, scope }),
        None => Err(Error::Unauthenticated),
    }
}
