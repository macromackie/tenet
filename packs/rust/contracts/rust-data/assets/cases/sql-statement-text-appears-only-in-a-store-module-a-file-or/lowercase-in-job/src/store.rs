//! Session storage.

use sqlx::PgPool;
use uuid::Uuid;

pub async fn revoke(pool: &PgPool, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("UPDATE sessions SET revoked = true WHERE id = $1").bind(id).execute(pool).await?;

    Ok(())
}
