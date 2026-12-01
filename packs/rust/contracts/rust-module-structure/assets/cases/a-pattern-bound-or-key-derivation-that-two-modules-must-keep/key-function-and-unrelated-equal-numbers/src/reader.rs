//! Reads sessions from the cache.

use std::collections::HashMap;

use crate::writer::cache_key;

/// The session token of a user.
pub fn load(cache: &HashMap<String, String>, user: u64) -> Option<&String> {
    cache.get(&cache_key(user))
}
