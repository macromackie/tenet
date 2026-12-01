//! Responses for the account page.

use std::{collections::HashMap, sync::Mutex};

use axum::{extract::State, http::header, response::IntoResponse, Json};
use uuid::Uuid;

use crate::{auth::Principal, orders::Order, App};

/// Rendered responses by user and path. An entry belongs to the one user it names.
pub struct ResponseCache {
    orders_by_user: Mutex<HashMap<(Uuid, &'static str), Vec<Order>>>,
}

/// The principal's own orders, served from that principal's cache entry when it has one.
pub async fn my_orders(State(app): State<App>, principal: Principal) -> impl IntoResponse {
    let key = (principal.user_id, "/me/orders");
    let cached = app.cache.orders_by_user.lock().map(|cache| cache.get(&key).cloned()).ok().flatten();
    let orders = match cached {
        Some(orders) => orders,
        None => app.orders.for_user(principal.user_id).await,
    };

    if let Ok(mut cache) = app.cache.orders_by_user.lock() {
        cache.insert(key, orders.clone());
    }

    ([(header::CACHE_CONTROL, "private, no-store")], Json(orders))
}
