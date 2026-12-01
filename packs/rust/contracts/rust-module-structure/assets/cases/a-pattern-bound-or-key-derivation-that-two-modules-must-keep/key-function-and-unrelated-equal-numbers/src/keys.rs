//! Cache keys.

/// The cache key of a user session.
pub fn cache_key(user: u64) -> String {
    format!("session:{user}:v2")
}
