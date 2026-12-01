use axum::{Json, http::StatusCode};
use serde::Deserialize;

use crate::mailer;

#[derive(Deserialize)]
pub struct NewUser {
    email: String,
}

pub async fn register(Json(body): Json<NewUser>) -> StatusCode {
    mailer::send_welcome(&body.email);

    StatusCode::CREATED
}
