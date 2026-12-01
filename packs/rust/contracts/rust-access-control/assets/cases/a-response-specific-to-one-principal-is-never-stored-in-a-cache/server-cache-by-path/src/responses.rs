//! Responses for the account page.

use std::{collections::HashMap, sync::Mutex};

use axum::{extract::State, Json};

use crate::{auth::Principal, orders::Order, App};

/// Rendered responses by request path, shared by every request.
pub struct ResponseCache {
    bodies_by_path: Mutex<HashMap<String, Vec<Order>>>,
}

/// The principal's own orders, served from the cache when it has the path.
pub async fn my_orders(State(app): State<App>, principal: Principal) -> Json<Vec<Order>> {
    if let Some(orders) = app.cache.bodies_by_path.lock().expect("cache lock").get("/me/orders") {
        return Json(orders.clone());
    }

    let orders = app.orders.for_user(principal.user_id).await;

    app.cache.bodies_by_path.lock().expect("cache lock").insert("/me/orders".to_owned(), orders.clone());

    Json(orders)
}
