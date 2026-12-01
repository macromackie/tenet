//! Refund an order.

use axum::{extract::{Path, State}, http::StatusCode};
use uuid::Uuid;

use crate::{auth::Principal, grants::Action, App};

/// Refund the order `order_id` when the principal holds the refund grant for its shop now.
pub async fn refund_order(State(app): State<App>, principal: Principal, Path(order_id): Path<Uuid>) -> Result<StatusCode, StatusCode> {
    let order = app.orders.find(order_id).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?.ok_or(StatusCode::NOT_FOUND)?;
    let grants = app.grants.read_current(principal.user_id).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    if !grants.allows(Action::RefundOrder, order.shop_id) {
        return Err(StatusCode::FORBIDDEN);
    }

    app.orders.refund(order.id).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(StatusCode::NO_CONTENT)
}
