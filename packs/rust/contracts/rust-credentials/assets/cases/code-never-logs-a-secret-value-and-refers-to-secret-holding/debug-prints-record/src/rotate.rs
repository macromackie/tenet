//! Rotate a stored secret.

use tracing::warn;

#[derive(Debug)]
pub struct SecretRecord {
    pub id: SecretId,
    pub value: String,
}

pub async fn rotate(db: &Db, secret_id: SecretId) -> Result<(), Error> {
    let record = db.find_secret(secret_id).await?.ok_or_else(|| Error::new(format!("secret {secret_id} not found")))?;
    let fresh = generate_value();

    if let Err(error) = db.store_secret(record.id, &fresh).await {
        warn!("could not store {record:?}: {error}");
        return Err(error);
    }

    Ok(())
}
