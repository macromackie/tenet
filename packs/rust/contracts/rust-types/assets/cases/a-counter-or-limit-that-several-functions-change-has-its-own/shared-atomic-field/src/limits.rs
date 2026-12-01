//! Checkout rate limits.

use std::sync::{atomic::{AtomicU64, Ordering}, Arc};

/// What every checkout handler shares.
pub struct Shared {
    pub checkouts_left: Arc<AtomicU64>,
}

/// Take one checkout from the limit.
pub fn start_checkout(shared: &Shared) {
    shared.checkouts_left.fetch_sub(1, Ordering::SeqCst);
}

/// Give one checkout back to the limit.
pub fn cancel_checkout(shared: &Shared) {
    shared.checkouts_left.fetch_add(1, Ordering::SeqCst);
}
