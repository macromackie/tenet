//! Expiry of tokens.

use std::time::{SystemTime, UNIX_EPOCH};

/// Whether a token issued at `issued` has expired at `now`.
pub fn is_expired(issued: u64, now: u64) -> bool {
    now.saturating_sub(issued) > 3600
}

/// The seconds since the epoch.
pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs()
}

#[cfg(test)]
mod tests {
    use super::is_expired;

    #[test]
    fn token_expires_after_an_hour() {
        assert!(is_expired(0, 3601));
    }
}
