//! Order storage.

use sqlx::PgPool;
use uuid::Uuid;

pub struct OrderStore {
    pool: PgPool,
}

impl OrderStore {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub fn pool(&self) -> &PgPool {
        &self.pool
    }

    pub async fn total(&self, id: Uuid) -> sqlx::Result<i64> {
        sqlx::query_scalar("SELECT total_cents FROM orders WHERE id = $1").bind(id).fetch_one(&self.pool).await
    }
}
