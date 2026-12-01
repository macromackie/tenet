//! Complete a job.

use sqlx::PgPool;

/// Record the verdict of `attempt`. False when the attempt is stale or the job already finished.
pub async fn finish(pool: &PgPool, id: i64, attempt: i32, verdict: Verdict) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let job = sqlx::query_as::<_, Job>("SELECT attempt, status FROM jobs WHERE id = $1 FOR UPDATE").bind(id).fetch_one(&mut *tx).await?;

    if job.attempt != attempt || job.status != Status::Running {
        return Ok(false);
    }

    sqlx::query("UPDATE jobs SET status = $1, finished_at = now() WHERE id = $2").bind(verdict.status()).bind(id).execute(&mut *tx).await?;
    tx.commit().await?;

    Ok(true)
}
