//! Refund an order.

use axum::{extract::{Path, State}, http::StatusCode, Json};
use serde::Deserialize;
use uuid::Uuid;

use crate::{auth::Principal, App};

/// The body of a refund request.
#[derive(Deserialize)]
pub struct RefundRequest {
    pub is_admin: bool,
}

/// Refund the order `order_id` when the request says the caller is an admin.
pub async fn refund_order(State(app): State<App>, _principal: Principal, Path(order_id): Path<Uuid>, Json(request): Json<RefundRequest>) -> Result<StatusCode, StatusCode> {
    if !request.is_admin {
        return Err(StatusCode::FORBIDDEN);
    }

    app.orders.refund(order_id).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(StatusCode::NO_CONTENT)
}
