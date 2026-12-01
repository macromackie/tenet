//! The session cookie that a login sets.

use crate::sessions::SessionId;

/// The `Set-Cookie` value that names a session. It holds the random session id, never the
/// access token, which stays in the session store on the server.
pub fn session_cookie(session: &SessionId, is_loopback_dev: bool) -> String {
    let secure = if is_loopback_dev { "" } else { "; Secure" };

    format!("session={session}; Path=/; HttpOnly; SameSite=Strict{secure}")
}
