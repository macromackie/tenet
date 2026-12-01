//! User storage.

use sqlx::PgPool;
use uuid::Uuid;

pub async fn names(pool: &PgPool, team: Uuid, newest_first: bool) -> sqlx::Result<Vec<String>> {
    let statement = if newest_first {
        "SELECT name FROM users WHERE team_id = $1 ORDER BY created_at DESC"
    } else {
        "SELECT name FROM users WHERE team_id = $1 ORDER BY name"
    };

    sqlx::query_scalar(statement).bind(team).fetch_all(pool).await
}

pub async fn rename(pool: &PgPool, id: Uuid, name: &str) -> sqlx::Result<()> {
    sqlx::query("UPDATE users SET name = $2 WHERE id = $1").bind(id).bind(name).execute(pool).await?;

    Ok(())
}
