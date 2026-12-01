//! Remove expired sessions.

use sqlx::PgPool;

const PURGE: &str = "delete from sessions \
    where expires_at < now()";

pub async fn run(pool: &PgPool) -> sqlx::Result<u64> {
    Ok(sqlx::query(PURGE).execute(pool).await?.rows_affected())
}
