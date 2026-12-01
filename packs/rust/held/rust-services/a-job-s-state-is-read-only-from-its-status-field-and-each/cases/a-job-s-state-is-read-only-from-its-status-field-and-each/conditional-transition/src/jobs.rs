//! Job state transitions.

use sqlx::PgPool;

#[derive(Clone, Copy, PartialEq)]
pub enum Status {
    Queued,
    Running,
    Succeeded,
    Failed,
}

const TRANSITIONS: &[(Status, Status)] = &[
    (Status::Queued, Status::Running),
    (Status::Running, Status::Succeeded),
    (Status::Running, Status::Failed),
    (Status::Failed, Status::Queued),
];

/// Move a job from `from` to `to`; false when another worker moved it first.
pub async fn transition(pool: &PgPool, id: i64, from: Status, to: Status) -> Result<bool, sqlx::Error> {
    assert!(TRANSITIONS.contains(&(from, to)));

    let result = sqlx::query("UPDATE jobs SET status = $1 WHERE id = $2 AND status = $3")
        .bind(to.as_str())
        .bind(id)
        .bind(from.as_str())
        .execute(pool)
        .await?;

    Ok(result.rows_affected() == 1)
}
