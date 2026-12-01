//! Rotate a stored secret.

use std::fmt;

pub enum RotateError {
    Missing(SecretId),
    Store(SecretId, DbError),
}

impl fmt::Display for RotateError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Missing(id) => write!(f, "secret {id} not found"),
            Self::Store(id, source) => write!(f, "secret {id} could not be stored: {source}"),
        }
    }
}

pub async fn rotate(db: &Db, id: SecretId) -> Result<(), RotateError> {
    let current = db.find_secret(id).await.map_err(|e| RotateError::Store(id, e))?.ok_or(RotateError::Missing(id))?;
    let next = generate_value();

    db.store_secret(current.id, &next).await.map_err(|e| RotateError::Store(id, e))?;
    log::info!(secret_id = id.0; "rotated");

    Ok(())
}
