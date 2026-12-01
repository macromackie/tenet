//! Complete a job.

use sqlx::PgPool;

/// Record the verdict of `attempt`. False when the attempt is stale or the job already finished.
pub async fn complete(pool: &PgPool, job_id: i64, attempt: i32, succeeded: bool) -> Result<bool, sqlx::Error> {
    let status = if succeeded { "succeeded" } else { "failed" };

    let result = sqlx::query("UPDATE jobs SET status = $1, finished_at = now() WHERE id = $2 AND attempt = $3 AND status = 'running'")
        .bind(status)
        .bind(job_id)
        .bind(attempt)
        .execute(pool)
        .await?;

    Ok(result.rows_affected() == 1)
}
