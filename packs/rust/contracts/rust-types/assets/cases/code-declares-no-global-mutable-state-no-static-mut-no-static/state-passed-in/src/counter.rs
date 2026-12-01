//! Count the carts a server has made.

use std::sync::atomic::{AtomicU64, Ordering};

/// The number of carts made, shared by the handlers that hold it.
pub struct CartCounter {
    made: AtomicU64,
}

impl CartCounter {
    /// Count one more cart, and return the new count.
    pub fn record(&self) -> u64 {
        self.made.fetch_add(1, Ordering::Relaxed).saturating_add(1)
    }
}

/// The most carts one counter reports.
pub static REPORT_LIMIT: u64 = 1_000;
