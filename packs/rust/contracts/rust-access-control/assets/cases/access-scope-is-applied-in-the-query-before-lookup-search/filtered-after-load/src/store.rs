//! Read orders for one principal.

use sqlx::PgPool;
use uuid::Uuid;

use crate::orders::Order;

/// One page of the orders of the principal's shop.
pub async fn list_orders(pool: &PgPool, shop_id: Uuid, limit: i64, offset: i64) -> sqlx::Result<Vec<Order>> {
    let orders = sqlx::query_as::<_, Order>("SELECT id, shop_id, total_cents FROM orders ORDER BY id LIMIT $1 OFFSET $2")
        .bind(limit)
        .bind(offset)
        .fetch_all(pool)
        .await?;

    Ok(orders.into_iter().filter(|order| order.shop_id == shop_id).collect())
}
