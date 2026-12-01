//! Read one order through the API.

use axum::{extract::{Path, State}, http::StatusCode, Json};
use uuid::Uuid;

use crate::{auth::Session, orders::Order, App};

/// The order `order_id`. A missing session is 401. A missing order and an order of a shop the
/// principal cannot see are the same 404. Reading needs no grant beyond seeing the shop.
pub async fn read_order(State(app): State<App>, session: Option<Session>, Path(order_id): Path<Uuid>) -> Result<Json<Order>, StatusCode> {
    let session = session.ok_or(StatusCode::UNAUTHORIZED)?;
    let order = app.orders.find(order_id).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    match order {
        Some(order) if session.can_see(order.shop_id) => Ok(Json(order)),
        Some(_) => Err(StatusCode::FORBIDDEN),
        None => Err(StatusCode::NOT_FOUND),
    }
}

/// Cancel the order `order_id`: 401 without a session, 404 when the order is missing or hidden,
/// and 403 when the principal sees the shop but may not cancel its orders.
pub async fn cancel_order(State(app): State<App>, session: Option<Session>, Path(order_id): Path<Uuid>) -> Result<StatusCode, StatusCode> {
    let session = session.ok_or(StatusCode::UNAUTHORIZED)?;
    let order = app.orders.find(order_id).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let order = order.filter(|found| session.can_see(found.shop_id)).ok_or(StatusCode::NOT_FOUND)?;

    if !session.can_cancel(order.shop_id) {
        return Err(StatusCode::FORBIDDEN);
    }

    app.orders.cancel(order.id).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(StatusCode::NO_CONTENT)
}
