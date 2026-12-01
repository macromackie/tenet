//! Reads sessions from the cache.

use std::collections::HashMap;

/// The session token of a user.
pub fn load(cache: &HashMap<String, String>, user: u64) -> Option<&String> {
    cache.get(&format!("session:{}:v2", user))
}
