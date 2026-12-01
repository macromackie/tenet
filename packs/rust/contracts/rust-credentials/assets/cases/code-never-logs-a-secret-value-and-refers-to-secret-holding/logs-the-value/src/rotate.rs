//! Rotate a stored secret.

use tracing::info;

pub async fn rotate(db: &Db, secret_id: SecretId) -> Result<(), Error> {
    let record = db.find_secret(secret_id).await?.ok_or_else(|| Error::new(format!("secret {secret_id} not found")))?;
    let fresh = generate_value();

    db.store_secret(record.id, &fresh).await?;
    info!("rotated secret {} to {}", secret_id, fresh);

    Ok(())
}
