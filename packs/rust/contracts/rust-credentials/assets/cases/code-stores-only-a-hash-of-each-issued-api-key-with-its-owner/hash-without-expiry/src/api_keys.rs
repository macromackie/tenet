//! Issue an API key.

use crate::{crypto::{random_secret, sha256_hex}, Db, Error};

/// What the caller receives once, when the key is issued.
pub struct IssuedKey {
    pub id: u64,
    pub secret: String,
}

/// Issue a key for the owner.
pub async fn issue_key(db: &Db, owner_id: u64) -> Result<IssuedKey, Error> {
    let secret = random_secret();
    let key_hash = sha256_hex(&secret);

    let id = db
        .insert("INSERT INTO api_keys (key_hash, owner_id) VALUES ($1, $2) RETURNING id", &[&key_hash, &owner_id])
        .await?;

    Ok(IssuedKey { id, secret })
}
