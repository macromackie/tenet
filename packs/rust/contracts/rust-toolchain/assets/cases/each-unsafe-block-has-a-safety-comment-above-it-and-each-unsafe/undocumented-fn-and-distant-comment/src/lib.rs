//! Read order bytes.

/// The first byte of `bytes`, read without a bounds check.
pub unsafe fn first_byte(bytes: &[u8]) -> u8 {
    // SAFETY: the caller promises that `bytes` is not empty.
    let pointer = bytes.as_ptr();
    let offset = 0;

    unsafe { *pointer.add(offset) }
}
