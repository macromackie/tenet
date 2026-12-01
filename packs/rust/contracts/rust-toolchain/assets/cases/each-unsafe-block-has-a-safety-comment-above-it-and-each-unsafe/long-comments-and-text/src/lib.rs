//! Read order bytes.

/**
 * The first byte of `bytes`, read without a bounds check.
 *
 * # Safety
 *
 * `bytes` must not be empty.
 */
pub unsafe fn first_byte(bytes: &[u8]) -> u8 {
    // SAFETY: the caller promises that `bytes` is not empty,
    // so index zero is in bounds.
    let first = unsafe {
        *bytes.get_unchecked(0)
    };

    first
}

/// What this crate writes before each block.
pub const RULE: &str = "unsafe { } needs a SAFETY comment";
