//! User storage.

use sqlx::PgPool;

pub async fn search(pool: &PgPool, name: Option<&str>) -> sqlx::Result<Vec<String>> {
    let mut statement = String::from("SELECT name FROM users WHERE active");

    if let Some(name) = name {
        statement.push_str(" AND name = '");
        statement.push_str(name);
        statement.push_str("'");
    }

    sqlx::query_scalar(&statement).fetch_all(pool).await
}
