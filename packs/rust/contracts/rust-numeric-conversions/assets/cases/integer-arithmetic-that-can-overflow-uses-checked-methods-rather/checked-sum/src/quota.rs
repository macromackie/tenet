//! Storage quota.

/// The bytes in use after an upload of `upload_bytes`, or `None` when the sum overflows.
pub fn used_after(used_bytes: u64, upload_bytes: u64) -> Option<u64> {
    used_bytes.checked_add(upload_bytes)
}
