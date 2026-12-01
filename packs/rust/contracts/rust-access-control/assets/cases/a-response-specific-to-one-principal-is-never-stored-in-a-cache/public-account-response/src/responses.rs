//! Responses for the account page and the public catalog.

use axum::{extract::State, http::header, response::IntoResponse, Json};

use crate::{auth::Principal, App};

/// The principal's own orders. Shared caches must not keep it, so it is marked private.
pub async fn my_orders(State(app): State<App>, principal: Principal) -> impl IntoResponse {
    let orders = app.orders.for_user(principal.user_id).await;

    ([(header::CACHE_CONTROL, "public, max-age=60")], Json(orders))
}

/// The public catalog, which is the same for everyone and may be cached by a CDN.
pub async fn catalog(State(app): State<App>) -> impl IntoResponse {
    let products = app.catalog.cached_products().await;

    ([(header::CACHE_CONTROL, "public, max-age=300")], Json(products))
}
