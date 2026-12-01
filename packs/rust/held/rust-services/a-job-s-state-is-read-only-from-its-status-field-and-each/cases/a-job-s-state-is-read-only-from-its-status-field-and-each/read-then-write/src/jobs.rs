//! Job state transitions.

use sqlx::PgPool;

#[derive(Clone, Copy, PartialEq)]
pub enum Status {
    Queued,
    Running,
    Succeeded,
    Failed,
}

/// Start a queued job.
pub async fn start(pool: &PgPool, id: i64) -> Result<bool, sqlx::Error> {
    let job = sqlx::query_as::<_, Job>("SELECT id, status FROM jobs WHERE id = $1").bind(id).fetch_one(pool).await?;
    if job.status != Status::Queued {
        return Ok(false);
    }

    sqlx::query("UPDATE jobs SET status = 'running' WHERE id = $1").bind(id).execute(pool).await?;

    Ok(true)
}
