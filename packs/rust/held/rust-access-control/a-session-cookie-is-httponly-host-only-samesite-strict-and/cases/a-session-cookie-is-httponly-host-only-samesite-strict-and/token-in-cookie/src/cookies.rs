//! The session cookie that a login sets.

use axum_extra::extract::cookie::{Cookie, SameSite};

/// The cookie that carries the user's access token.
pub fn session_cookie(access_token: &str, is_loopback_dev: bool) -> Cookie<'static> {
    Cookie::build(("session", access_token.to_owned()))
        .path("/")
        .http_only(true)
        .same_site(SameSite::Strict)
        .secure(!is_loopback_dev)
        .build()
}
