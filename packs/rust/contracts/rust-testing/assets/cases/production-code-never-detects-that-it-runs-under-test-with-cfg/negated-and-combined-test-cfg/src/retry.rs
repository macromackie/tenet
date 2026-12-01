//! Retry waits.

/// The wait before retry `attempt`, in milliseconds.
pub fn wait_ms(attempt: u32) -> u64 {
    let base = if cfg!(not(test)) { 1000 } else { 1 };
    base * u64::from(attempt)
}

/// The cap on the wait, in milliseconds.
pub fn cap_ms() -> u64 {
    if cfg!(all(unix, test)) { 5 } else { 60_000 }
}
