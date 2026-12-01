//! Order storage.

use sqlx::{PgPool, postgres::PgRow};

pub struct OrderStore {
    pool: PgPool,
}

impl OrderStore {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn rows(&self, statement: &str) -> sqlx::Result<Vec<PgRow>> {
        sqlx::query(statement).fetch_all(&self.pool).await
    }
}
