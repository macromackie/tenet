//! Read orders for one principal.

use sqlx::PgPool;
use uuid::Uuid;

use crate::orders::Order;

/// One page of the orders of the principal's shop, and the count of all of them.
pub async fn list_orders(pool: &PgPool, shop_id: Uuid, limit: i64, offset: i64) -> sqlx::Result<(Vec<Order>, i64)> {
    let orders = sqlx::query_as::<_, Order>("SELECT id, shop_id, total_cents FROM orders WHERE shop_id = $1 ORDER BY id LIMIT $2 OFFSET $3")
        .bind(shop_id)
        .bind(limit)
        .bind(offset)
        .fetch_all(pool)
        .await?;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM orders WHERE shop_id = $1").bind(shop_id).fetch_one(pool).await?;

    Ok((orders, count))
}
