//! Issue an API key.

use crate::{crypto::random_secret, Db, Error};

/// What the caller receives when the key is issued.
pub struct IssuedKey {
    pub id: u64,
    pub secret: String,
}

/// Issue a key for the owner.
pub async fn issue_key(db: &Db, owner_id: u64, scope: &str, expires_at: i64) -> Result<IssuedKey, Error> {
    let secret = random_secret();

    let id = db
        .insert("INSERT INTO api_keys (secret, owner_id, scope, expires_at) VALUES ($1, $2, $3, $4) RETURNING id", &[&secret, &owner_id, &scope, &expires_at])
        .await?;

    Ok(IssuedKey { id, secret })
}
