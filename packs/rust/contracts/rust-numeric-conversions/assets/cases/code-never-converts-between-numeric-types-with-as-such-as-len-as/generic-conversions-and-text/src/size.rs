//! The size of an upload, converted with checks and never as `len as u64`.

use core::num::TryFromIntError as SizeError;

/// The size in bytes of a body, or an error when it does not fit in `u64`.
pub fn body_bytes(body: &[u8]) -> Result<u64, SizeError> {
    TryFrom::try_from(body.len())
}

/// The size of `parts` chunks of `chunk_bytes` each, or `None` when it overflows.
pub fn chunked_bytes(parts: u32, chunk_bytes: u64) -> Option<u64> {
    let wide: u64 = parts.into();

    wide.checked_mul(chunk_bytes)
}

/// One when the body is empty.
pub fn empty_flag(body: &[u8]) -> u8 {
    <u8 as From<bool>>::from(body.is_empty())
}

/// What the code above avoids.
pub const AVOIDED: &str = "body.len() as u64";
