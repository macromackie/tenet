//! Count the carts a server has made, never in a `static mut`.

use std::sync::{atomic::{AtomicU64, Ordering}, Arc};

/// The currencies a cart accepts.
pub static CURRENCIES: &[&str] = &["EUR", "USD"];

/// A shared counter that starts at zero.
pub fn new_counter() -> Arc<AtomicU64> {
    Arc::new(AtomicU64::new(0))
}

/// Count one more cart on a shared counter, and return the new count.
pub fn record(made: &Arc<AtomicU64>) -> u64 {
    made.fetch_add(1, Ordering::Relaxed).saturating_add(1)
}

/// The text of what this module avoids.
pub const AVOIDED: &str = "thread_local! { static BUFFER: Mutex<u8> }";
