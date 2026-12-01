//! Export a report.

use sqlx::PgPool;

pub async fn rows(pool: &PgPool, owner: &str, sort: &str) -> sqlx::Result<Vec<String>> {
    let statement = format!("SELECT name FROM reports WHERE owner = $1 ORDER BY {sort}");

    sqlx::query_scalar(&statement).bind(owner).fetch_all(pool).await
}
