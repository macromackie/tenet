//! Time source.

use std::time::{SystemTime, UNIX_EPOCH};

/// The seconds since the epoch, or 0 under test.
pub fn now() -> u64 {
    if cfg!(test) {
        0
    } else {
        SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs()
    }
}
