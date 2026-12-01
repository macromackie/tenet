//! The size of an upload.

/// The size in bytes of a body.
pub fn body_bytes(body: &[u8]) -> u64 {
    body.len() as u64
}
