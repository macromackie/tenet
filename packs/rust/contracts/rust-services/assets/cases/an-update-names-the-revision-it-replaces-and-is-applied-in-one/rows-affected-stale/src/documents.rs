//! Edit a document.

use sqlx::PgPool;

pub struct Revision(pub i32);

pub enum SaveError {
    Stale { expected: i32 },
    Database(sqlx::Error),
}

pub async fn save(pool: &PgPool, id: i64, replaces: Revision, body: &str) -> Result<Revision, SaveError> {
    let done = sqlx::query("UPDATE documents SET body = $1, revision = $3 + 1 WHERE id = $2 AND revision = $3")
        .bind(body)
        .bind(id)
        .bind(replaces.0)
        .execute(pool)
        .await
        .map_err(SaveError::Database)?;

    match done.rows_affected() {
        0 => Err(SaveError::Stale { expected: replaces.0 }),
        _ => Ok(Revision(replaces.0 + 1)),
    }
}
