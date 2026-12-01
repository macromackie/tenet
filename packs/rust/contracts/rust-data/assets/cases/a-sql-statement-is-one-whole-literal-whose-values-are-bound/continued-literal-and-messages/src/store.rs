//! User storage.

use sqlx::PgPool;
use uuid::Uuid;

pub async fn active_names(pool: &PgPool, team: Uuid, limit: i64) -> sqlx::Result<Vec<String>> {
    let names: Vec<String> = sqlx::query_scalar(
        "SELECT name \
         FROM users \
         WHERE team_id = $1 AND active \
         LIMIT $2",
    )
    .bind(team)
    .bind(limit)
    .fetch_all(pool)
    .await?;
    let mut line = String::from("loaded ");

    line.push_str(&format!("{} names from users", names.len()));
    println!("{line}");

    Ok(names)
}
