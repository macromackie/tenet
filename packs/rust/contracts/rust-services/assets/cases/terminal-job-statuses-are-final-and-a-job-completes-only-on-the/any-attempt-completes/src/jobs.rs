//! Complete a job.

use sqlx::PgPool;

/// Record a verdict for the job.
pub async fn complete(pool: &PgPool, job_id: i64, succeeded: bool) -> Result<bool, sqlx::Error> {
    let status = if succeeded { "succeeded" } else { "failed" };

    let result = sqlx::query("UPDATE jobs SET status = $1, finished_at = now() WHERE id = $2 AND status = 'running'")
        .bind(status)
        .bind(job_id)
        .execute(pool)
        .await?;

    Ok(result.rows_affected() == 1)
}
