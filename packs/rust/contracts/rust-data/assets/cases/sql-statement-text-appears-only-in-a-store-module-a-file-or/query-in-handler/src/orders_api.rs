//! Order routes.

use axum::{extract::{Path, State}, Json};
use sqlx::PgPool;
use uuid::Uuid;

pub async fn show_items(State(pool): State<PgPool>, Path(id): Path<Uuid>) -> Json<Vec<String>> {
    let names = sqlx::query_scalar("SELECT name FROM order_items WHERE order_id = $1").bind(id).fetch_all(&pool).await;

    Json(names.unwrap_or_default())
}
