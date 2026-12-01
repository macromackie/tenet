//! Order storage.

use sqlx::PgPool;
use uuid::Uuid;

pub struct OrderStore(PgPool);

pub enum Status {
    Open,
    Closed,
}

impl OrderStore {
    pub fn new(pool: PgPool) -> Self {
        Self(pool)
    }

    pub async fn is_up(&self) -> bool {
        sqlx::query("SELECT 1").execute(&self.0).await.is_ok()
    }

    pub async fn ids(&self, status: Status) -> sqlx::Result<Vec<Uuid>> {
        let statement = match status {
            Status::Open => "SELECT id FROM orders WHERE closed_at IS NULL",
            Status::Closed => "SELECT id FROM orders WHERE closed_at IS NOT NULL",
        };

        sqlx::query_scalar(statement).fetch_all(&self.0).await
    }
}
