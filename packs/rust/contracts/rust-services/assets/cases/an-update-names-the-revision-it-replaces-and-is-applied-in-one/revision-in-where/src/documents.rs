//! Edit a document.

use sqlx::PgPool;

pub enum EditError {
    Conflict,
    Database(sqlx::Error),
}

pub async fn edit(pool: &PgPool, id: i64, expected_revision: i32, body: &str) -> Result<i32, EditError> {
    let row: Option<(i32,)> = sqlx::query_as("UPDATE documents SET body = $1, revision = revision + 1 WHERE id = $2 AND revision = $3 RETURNING revision")
        .bind(body)
        .bind(id)
        .bind(expected_revision)
        .fetch_optional(pool)
        .await
        .map_err(EditError::Database)?;

    row.map(|(revision,)| revision).ok_or(EditError::Conflict)
}
