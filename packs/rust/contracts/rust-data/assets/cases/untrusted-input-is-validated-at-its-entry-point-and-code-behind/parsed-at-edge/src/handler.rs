use axum::{Json, http::StatusCode};
use serde::Deserialize;

use crate::{email::Email, service};

#[derive(Deserialize)]
pub struct NewUser {
    email: String,
}

pub async fn register(Json(body): Json<NewUser>) -> Result<StatusCode, StatusCode> {
    let email = Email::parse(&body.email).map_err(|_| StatusCode::UNPROCESSABLE_ENTITY)?;
    service::register(&email);

    Ok(StatusCode::CREATED)
}
