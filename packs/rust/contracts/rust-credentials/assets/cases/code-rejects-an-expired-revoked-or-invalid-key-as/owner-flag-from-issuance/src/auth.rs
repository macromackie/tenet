//! Authenticate an API key.

use crate::{crypto::sha256_hex, Db, Error, Principal};

/// The principal behind the secret, or `Unauthenticated`.
pub async fn authenticate(db: &Db, secret: &str, now: i64) -> Result<Principal, Error> {
    let key = db.find_key(&sha256_hex(secret)).await?.ok_or(Error::Unauthenticated)?;

    if key.revoked_at.is_some() || key.expires_at <= now || !key.owner_active {
        return Err(Error::Unauthenticated);
    }

    Ok(Principal { user_id: key.owner_id, scope: key.scope })
}
