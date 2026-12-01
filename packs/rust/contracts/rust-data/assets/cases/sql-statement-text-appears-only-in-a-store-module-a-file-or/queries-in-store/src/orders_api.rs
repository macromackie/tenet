//! Order routes.

use axum::{extract::{Path, State}, Json};
use sqlx::PgPool;
use uuid::Uuid;

use crate::store;

pub async fn show_total(State(pool): State<PgPool>, Path(id): Path<Uuid>) -> Json<i64> {
    Json(store::order_total(&pool, id).await.unwrap_or_default())
}
