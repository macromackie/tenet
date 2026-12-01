//! User storage.

use sqlx::PgPool;

pub async fn name_in(pool: &PgPool, table: &str, id: &str) -> sqlx::Result<String> {
    let statement = format!("SELECT name FROM {table} WHERE id = '{id}'");

    sqlx::query_scalar(&statement).fetch_one(pool).await
}
