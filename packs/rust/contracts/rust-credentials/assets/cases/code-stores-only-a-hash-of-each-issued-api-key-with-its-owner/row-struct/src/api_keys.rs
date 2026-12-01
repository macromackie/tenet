//! Issue an API key.

use crate::{crypto::{random_secret, sha256_hex}, Db, Error};

/// The row kept for a key.
struct KeyRow {
    digest: String,
    owner_id: u64,
    scope: String,
    expires_at: i64,
}

/// The one response that carries the secret.
pub struct Issuance {
    pub key_id: u64,
    pub secret: String,
}

/// Create a key for the owner and keep only its digest.
pub async fn create(db: &Db, owner_id: u64, scope: String, expires_at: i64) -> Result<Issuance, Error> {
    let secret = random_secret();
    let row = KeyRow { digest: sha256_hex(&secret), owner_id, scope, expires_at };

    let key_id = db
        .insert("INSERT INTO api_keys (key_hash, owner_id, scope, expires_at) VALUES ($1, $2, $3, $4) RETURNING id", &[&row.digest, &row.owner_id, &row.scope, &row.expires_at])
        .await?;

    Ok(Issuance { key_id, secret })
}
