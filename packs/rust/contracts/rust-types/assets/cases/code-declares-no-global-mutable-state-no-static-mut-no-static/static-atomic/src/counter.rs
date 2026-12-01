//! Count the carts a server has made.

use std::sync::atomic::{AtomicU64, Ordering};

static CARTS_MADE: AtomicU64 = AtomicU64::new(0);

/// Count one more cart, and return the new count.
pub fn record() -> u64 {
    CARTS_MADE.fetch_add(1, Ordering::Relaxed).saturating_add(1)
}
