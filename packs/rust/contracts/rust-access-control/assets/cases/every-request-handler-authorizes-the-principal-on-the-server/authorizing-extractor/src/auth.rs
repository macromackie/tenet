//! The extractor that authorizes a request against current grants.

use axum::{extract::{FromRequestParts, Path}, http::{request::Parts, StatusCode}};
use uuid::Uuid;

use crate::{grants::Guarded, App};

/// A request whose principal holds the grant `A` on its target now.
pub struct Authorized<A: Guarded> {
    pub target: A::Target,
}

impl<A: Guarded> FromRequestParts<App> for Authorized<A> {
    type Rejection = StatusCode;

    async fn from_request_parts(parts: &mut Parts, app: &App) -> Result<Self, StatusCode> {
        let principal = app.sessions.principal(parts).await.ok_or(StatusCode::UNAUTHORIZED)?;
        let Path(id) = Path::<Uuid>::from_request_parts(parts, app).await.map_err(|_| StatusCode::NOT_FOUND)?;
        let target = A::load(app, id).await.ok_or(StatusCode::NOT_FOUND)?;
        let grants = app.grants.read_current(principal.user_id).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

        if !grants.allows(A::ACTION, A::shop_of(&target)) {
            return Err(StatusCode::FORBIDDEN);
        }

        Ok(Self { target })
    }
}
