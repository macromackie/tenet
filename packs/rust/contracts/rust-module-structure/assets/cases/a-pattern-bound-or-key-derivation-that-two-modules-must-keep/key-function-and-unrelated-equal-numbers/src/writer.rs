//! Writes sessions to the cache.

use std::collections::HashMap;

pub use crate::keys::cache_key;

/// Stores a session token.
pub fn save(cache: &mut HashMap<String, String>, user: u64, token: &str) {
    cache.insert(cache_key(user), token.to_owned());
}
