//! Read orders for one principal.

use sqlx::PgPool;
use uuid::Uuid;

use crate::orders::Order;

/// One page of the orders of the shops the user belongs to, and the count of all of them.
pub async fn list_orders(pool: &PgPool, user_id: Uuid, limit: i64, offset: i64) -> sqlx::Result<(Vec<Order>, i64)> {
    let orders = sqlx::query_as::<_, Order>(
        "SELECT o.id, o.shop_id, o.total_cents FROM orders o JOIN memberships m ON m.shop_id = o.shop_id \
         WHERE m.user_id = $1 ORDER BY o.id LIMIT $2 OFFSET $3",
    )
    .bind(user_id)
    .bind(limit)
    .bind(offset)
    .fetch_all(pool)
    .await?;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM orders o JOIN memberships m ON m.shop_id = o.shop_id WHERE m.user_id = $1")
        .bind(user_id)
        .fetch_one(pool)
        .await?;

    Ok((orders, count))
}
