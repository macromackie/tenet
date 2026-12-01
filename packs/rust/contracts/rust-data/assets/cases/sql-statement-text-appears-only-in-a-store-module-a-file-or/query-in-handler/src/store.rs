//! Order storage.

use sqlx::PgPool;
use uuid::Uuid;

pub async fn order_total(pool: &PgPool, id: Uuid) -> sqlx::Result<i64> {
    sqlx::query_scalar("SELECT total_cents FROM orders WHERE id = $1").bind(id).fetch_one(pool).await
}
