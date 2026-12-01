//! The size of an upload.

use core::num::TryFromIntError;

/// The size in bytes of a body, or an error when it does not fit in `u64`.
pub fn body_bytes(body: &[u8]) -> Result<u64, TryFromIntError> {
    u64::try_from(body.len())
}

/// The size of `parts` chunks of `chunk_bytes` each, or `None` when it overflows.
pub fn chunked_bytes(parts: u32, chunk_bytes: u64) -> Option<u64> {
    u64::from(parts).checked_mul(chunk_bytes)
}
