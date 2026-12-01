//! Issue an API key.

use crate::{crypto::{random_secret, sha256_hex}, Db, Error};

/// What the caller receives once, when the key is issued.
pub struct IssuedKey {
    pub id: u64,
    pub secret: String,
}

/// Issue a key for the owner. Only the hash of the secret is stored.
pub async fn issue_key(db: &Db, owner_id: u64, scope: &str, expires_at: i64) -> Result<IssuedKey, Error> {
    let secret = random_secret();
    let key_hash = sha256_hex(&secret);

    let id = db
        .insert("INSERT INTO api_keys (key_hash, owner_id, scope, expires_at) VALUES ($1, $2, $3, $4) RETURNING id", &[&key_hash, &owner_id, &scope, &expires_at])
        .await?;

    Ok(IssuedKey { id, secret })
}
