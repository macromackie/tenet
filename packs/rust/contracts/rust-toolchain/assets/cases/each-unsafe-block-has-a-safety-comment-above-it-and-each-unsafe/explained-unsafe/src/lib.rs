//! Read order bytes.

/// The first byte of `bytes`, read without a bounds check.
///
/// # Safety
///
/// `bytes` must not be empty.
pub unsafe fn first_byte(bytes: &[u8]) -> u8 {
    // SAFETY: the caller promises that `bytes` is not empty.
    unsafe { *bytes.get_unchecked(0) }
}

/// The first byte, or `None` for empty input.
pub fn checked_first(bytes: &[u8]) -> Option<u8> {
    if bytes.is_empty() {
        return None;
    }

    // SAFETY: the check above makes `bytes` non-empty.
    let first = unsafe { first_byte(bytes) };

    Some(first)
}
