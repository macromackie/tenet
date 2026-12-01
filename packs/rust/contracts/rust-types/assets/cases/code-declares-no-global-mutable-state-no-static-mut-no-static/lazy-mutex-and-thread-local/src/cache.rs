//! Cache cart totals.

use std::{cell::RefCell, collections::HashMap, sync::{LazyLock, Mutex}};

static TOTALS: LazyLock<Mutex<HashMap<String, u64>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

thread_local! {
    static BUFFER: RefCell<String> = RefCell::new(String::new());
}

/// The cached total of a cart.
pub fn cached_total(cart: &str) -> Option<u64> {
    TOTALS.lock().ok()?.get(cart).copied()
}
