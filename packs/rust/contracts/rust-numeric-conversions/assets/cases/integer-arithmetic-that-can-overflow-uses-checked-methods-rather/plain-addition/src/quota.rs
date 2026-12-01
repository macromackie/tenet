//! Storage quota.

/// The bytes in use after an upload of `upload_bytes`.
pub fn used_after(used_bytes: u64, upload_bytes: u64) -> u64 {
    used_bytes + upload_bytes
}
