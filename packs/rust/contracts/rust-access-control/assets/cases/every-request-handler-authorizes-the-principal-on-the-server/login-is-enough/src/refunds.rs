//! Refund an order.

use axum::{extract::{Path, State}, http::StatusCode};
use uuid::Uuid;

use crate::{auth::Principal, App};

/// Refund the order `order_id` for any principal with a session.
pub async fn refund_order(State(app): State<App>, principal: Principal, Path(order_id): Path<Uuid>) -> Result<StatusCode, StatusCode> {
    if !principal.has_session {
        return Err(StatusCode::UNAUTHORIZED);
    }

    app.orders.refund(order_id).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(StatusCode::NO_CONTENT)
}
