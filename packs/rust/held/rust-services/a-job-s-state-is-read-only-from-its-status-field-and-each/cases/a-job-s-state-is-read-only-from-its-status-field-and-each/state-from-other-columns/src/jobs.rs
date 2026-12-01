//! Job state transitions.

use sqlx::PgPool;

/// Start a job that no worker has taken.
pub async fn start(pool: &PgPool, id: i64, worker: &str) -> Result<bool, sqlx::Error> {
    let job = sqlx::query_as::<_, Job>("SELECT id, status, worker, finished_at FROM jobs WHERE id = $1").bind(id).fetch_one(pool).await?;
    let is_queued = job.worker.is_none() && job.finished_at.is_none();
    if !is_queued {
        return Ok(false);
    }

    let result = sqlx::query("UPDATE jobs SET status = 'running', worker = $2 WHERE id = $1 AND worker IS NULL")
        .bind(id)
        .bind(worker)
        .execute(pool)
        .await?;

    Ok(result.rows_affected() == 1)
}
