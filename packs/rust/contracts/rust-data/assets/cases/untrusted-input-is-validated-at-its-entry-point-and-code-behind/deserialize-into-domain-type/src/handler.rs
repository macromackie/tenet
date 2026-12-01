use axum::{Json, http::StatusCode};
use serde::Deserialize;

use crate::email::Email;

#[derive(Deserialize)]
pub struct NewUser {
    email: Email,
}

pub async fn register(Json(body): Json<NewUser>) -> StatusCode {
    println!("welcome {}", body.email.as_str());

    StatusCode::CREATED
}
