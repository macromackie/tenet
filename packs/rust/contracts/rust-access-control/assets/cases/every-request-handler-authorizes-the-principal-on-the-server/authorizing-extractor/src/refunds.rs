//! Refund an order.

use axum::{extract::State, http::StatusCode};

use crate::{auth::Authorized, grants::RefundOrder, App};

/// Refund an order. `Authorized` has checked the refund grant for the order's shop.
pub async fn refund_order(State(app): State<App>, allowed: Authorized<RefundOrder>) -> Result<StatusCode, StatusCode> {
    app.orders.refund(allowed.target.id).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(StatusCode::NO_CONTENT)
}
