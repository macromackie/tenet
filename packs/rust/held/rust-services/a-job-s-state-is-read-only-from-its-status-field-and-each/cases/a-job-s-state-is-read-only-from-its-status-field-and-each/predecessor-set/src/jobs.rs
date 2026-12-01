//! Job state transitions.

use sqlx::PgPool;

#[derive(Clone, Copy)]
pub enum Status {
    Queued,
    Running,
    Succeeded,
    Failed,
}

impl Status {
    /// The statuses from which a job may move to this one.
    fn predecessors(self) -> &'static [&'static str] {
        match self {
            Self::Queued => &["failed"],
            Self::Running => &["queued"],
            Self::Succeeded | Self::Failed => &["running"],
        }
    }
}

/// Move a job to `next`; false when its status is not a valid predecessor.
pub async fn advance(pool: &PgPool, job_id: i64, next: Status) -> Result<bool, sqlx::Error> {
    let moved = sqlx::query("UPDATE jobs SET status = $1 WHERE id = $2 AND status = ANY($3)")
        .bind(next.as_str())
        .bind(job_id)
        .bind(next.predecessors())
        .execute(pool)
        .await?
        .rows_affected();

    Ok(moved > 0)
}
