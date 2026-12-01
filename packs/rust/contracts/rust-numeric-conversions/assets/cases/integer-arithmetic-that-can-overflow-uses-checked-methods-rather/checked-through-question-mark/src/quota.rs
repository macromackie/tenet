//! Storage quota.

/// The bytes in use after an upload of `upload_bytes`, or `None` when the sum overflows.
pub fn used_after(used_bytes: u64, upload_bytes: u64) -> Option<u64> {
    let used = u64::checked_add(used_bytes, upload_bytes)?;

    Some(used)
}

/// The share of the quota in use.
pub fn share(used: f64, free: f64) -> f64 {
    used / (used + free)
}
