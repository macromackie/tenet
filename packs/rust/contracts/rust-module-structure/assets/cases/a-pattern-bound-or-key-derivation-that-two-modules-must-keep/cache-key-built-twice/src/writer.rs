//! Writes sessions to the cache.

use std::collections::HashMap;

/// Stores a session token.
pub fn save(cache: &mut HashMap<String, String>, user: u64, token: &str) {
    cache.insert(format!("session:{user}:v2"), token.to_owned());
}
