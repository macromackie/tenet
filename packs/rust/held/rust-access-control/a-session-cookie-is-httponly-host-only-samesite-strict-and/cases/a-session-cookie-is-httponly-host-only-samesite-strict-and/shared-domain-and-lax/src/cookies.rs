//! The session cookie that a login sets.

use axum_extra::extract::cookie::{Cookie, SameSite};

use crate::sessions::SessionId;

/// The cookie that names a session. It holds the random session id, never the access token,
/// which stays in the session store on the server.
pub fn session_cookie(session: &SessionId, is_loopback_dev: bool) -> Cookie<'static> {
    Cookie::build(("session", session.to_string()))
        .path("/")
        .http_only(true)
        .domain("example.com")
        .same_site(SameSite::Lax)
        .secure(!is_loopback_dev)
        .build()
}
