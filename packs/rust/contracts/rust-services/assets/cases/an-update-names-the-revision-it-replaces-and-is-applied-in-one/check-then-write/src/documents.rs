//! Edit a document.

use sqlx::PgPool;

pub enum EditError {
    Conflict,
    Database(sqlx::Error),
}

pub async fn edit(pool: &PgPool, id: i64, expected_revision: i32, body: &str) -> Result<i32, EditError> {
    let (current,): (i32,) = sqlx::query_as("SELECT revision FROM documents WHERE id = $1").bind(id).fetch_one(pool).await.map_err(EditError::Database)?;
    if current != expected_revision {
        return Err(EditError::Conflict);
    }

    sqlx::query("UPDATE documents SET body = $1, revision = revision + 1 WHERE id = $2").bind(body).bind(id).execute(pool).await.map_err(EditError::Database)?;

    Ok(current + 1)
}
